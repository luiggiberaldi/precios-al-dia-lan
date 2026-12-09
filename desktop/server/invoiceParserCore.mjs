/**
 * invoiceParserCore.mjs — Motor compartido para leer facturas de proveedores
 * venezolanos con Groq Vision (`meta-llama/llama-4-scout-17b-16e-instruct`).
 *
 * Usado por `worker.js` (`preciosaldia-app`) y `worker.lan-web.js`
 * (`preciosaldia-lan-supervisor`) para evitar duplicación y ocultar las
 * `GROQ_KEYS` en el servidor (saltando además el geo-bloqueo desde Venezuela).
 */

export const INVOICE_VISION_MODEL = 'qwen/qwen3.8-27b';
export const MAX_IMAGE_DATA_URI_CHARS = 5_500_000; // ~4 MB base64

const INVOICE_SYSTEM_PROMPT = `Eres un extractor experto de facturas y notas de entrega de distribuidores y mayoristas en Venezuela.
Devuelve UNICAMENTE un objeto JSON valido (sin texto extra ni bloques markdown) con esta estructura exacta:
{
  "supplierName": "Nombre del proveedor o distribuidora (vacio si no se ve)",
  "invoiceNumber": "Numero de factura o nota de entrega (vacio si no se ve)",
  "invoiceDate": "YYYY-MM-DD (vacio si no se ve)",
  "currency": "USD o BS (elige BS si los montos estan en bolivares/Bs/VES, USD si estan en dolares/$)",
  "invoiceTotal": 0,
  "items": [
    {
      "name": "Nombre limpio y legible del producto (incluye marca y peso/tamaño si aparece, ej: Harina PAN 1Kg)",
      "barcode": "Codigo de barras o SKU si aparece (vacio si no hay)",
      "qty": 1,
      "unitsPerPackage": 1,
      "unitCost": 0,
      "lineTotal": 0,
      "isWeight": false,
      "confidence": "high | medium | low"
    }
  ]
}
Reglas estrictas:
1. NO inventes productos ni precios que no esten en la imagen.
2. Si una linea dice bulto/caja/fardo/display con cantidad interna (ej. "2 Bultos x 24 Harina PAN" o "20X1KG" a $24 el bulto), pon qty=2, unitsPerPackage=24, unitCost=24 (costo del bulto tal como viene en la factura), lineTotal=48.
3. Si la cantidad facturada es peso o volumen a granel (ej. "5.45 KG QUESO"), pon "isWeight": true y "unitsPerPackage": 1.
4. Si un numero es borroso o dudoso, pon "confidence": "low" para que el dueno lo revise.
5. Todos los numeros deben ser numeros JSON con punto decimal (ej. 12.50, nunca "12,50" ni "$12.50").
6. Si no se puede leer ninguna linea de producto, devuelve "items": [].`;

/**
 * Extrae un objeto JSON desde la respuesta de texto del modelo (tolera bloques ```json).
 */
export function extractJsonFromModelText(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function toCleanNumber(val, fallback = 0) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val !== 'string') return fallback;
  const cleaned = val.trim().replace(/[^0-9.,-]/g, '');
  if (!cleaned) return fallback;
  // Si tiene coma y punto, asumimos formato 1.234,56 -> 1234.56 o 1,234.56 -> 1234.56
  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized = cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned.replace(/,/g, '');
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? num : fallback;
}

export function normalizeParsedInvoice(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const currencyRaw = String(obj.currency || 'USD').trim().toUpperCase();
  const currency = currencyRaw === 'BS' || currencyRaw === 'VES' || currencyRaw === 'BS.' ? 'BS' : 'USD';

  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items = rawItems
    .map((it) => {
      if (!it || typeof it !== 'object') return null;
      const name = String(it.name || '').trim();
      if (!name) return null;
      const qty = Math.max(0, toCleanNumber(it.qty, 1));
      const unitsPerPackage = Math.max(1, Math.trunc(toCleanNumber(it.unitsPerPackage, 1)) || 1);
      const unitCost = Math.max(0, toCleanNumber(it.unitCost, 0));
      const lineTotal = Math.max(0, toCleanNumber(it.lineTotal, qty * unitCost));
      const confRaw = String(it.confidence || 'medium').toLowerCase();
      const confidence = confRaw === 'high' || confRaw === 'low' ? confRaw : 'medium';
      const isWeight = Boolean(it.isWeight);
      return {
        name,
        barcode: String(it.barcode || '').trim(),
        qty: qty > 0 ? qty : 1,
        unitsPerPackage: isWeight ? 1 : unitsPerPackage,
        unitCost,
        lineTotal,
        isWeight,
        confidence,
      };
    })
    .filter(Boolean);

  return {
    supplierName: String(obj.supplierName || '').trim(),
    invoiceNumber: String(obj.invoiceNumber || '').trim(),
    invoiceDate: /^\d{4}-\d{2}-\d{2}$/.test(String(obj.invoiceDate || '').trim())
      ? String(obj.invoiceDate).trim()
      : '',
    currency,
    invoiceTotal: Math.max(0, toCleanNumber(obj.invoiceTotal, 0)),
    items,
  };
}

export async function parseInvoiceWithGroq({
  imageDataUri,
  groqKeys,
  fetchImpl = fetch,
  model = INVOICE_VISION_MODEL,
}) {
  if (typeof imageDataUri !== 'string' || !/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(imageDataUri)) {
    return { ok: false, status: 400, error: 'Imagen inválida. Sube una foto JPG, PNG o WEBP.' };
  }
  if (imageDataUri.length > MAX_IMAGE_DATA_URI_CHARS) {
    return { ok: false, status: 413, error: 'La foto es muy pesada. Intenta con una foto más liviana.' };
  }

  const keysList = (Array.isArray(groqKeys) ? groqKeys : String(groqKeys || '').split(','))
    .map((k) => String(k).trim())
    .filter(Boolean);

  if (keysList.length === 0) {
    return {
      ok: false,
      status: 503,
      error: 'El lector de facturas con IA aún no tiene llaves configuradas en el servidor.',
    };
  }

  const payload = JSON.stringify({
    model,
    temperature: 0.1,
    max_tokens: 2048,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `${INVOICE_SYSTEM_PROMPT}\n\nLee esta factura o nota de entrega de proveedor y devuelve el JSON indicado.`,
          },
          {
            type: 'image_url',
            image_url: { url: imageDataUri },
          },
        ],
      },
    ],
  });

  const startIndex = Math.trunc(Math.random() * keysList.length);
  let lastStatus = 503;

  for (let attempt = 0; attempt < keysList.length; attempt++) {
    const keyIndex = (startIndex + attempt) % keysList.length;
    const apiKey = keysList[keyIndex];

    try {
      const res = await fetchImpl('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: payload,
      });

      if (res.status === 429 || res.status === 401 || res.status === 403 || res.status >= 500) {
        lastStatus = res.status;
        continue;
      }

      if (!res.ok) {
        return {
          ok: false,
          status: 502,
          error: 'No se pudo interpretar la foto de la factura. Intenta tomarla con mejor luz y enfoque.',
        };
      }

      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content || '';
      const parsed = extractJsonFromModelText(content);
      if (!parsed) {
        return {
          ok: false,
          status: 502,
          error: 'La IA no devolvió una tabla legible. Intenta acercar un poco más la cámara a los productos.',
        };
      }

      return {
        ok: true,
        status: 200,
        invoice: normalizeParsedInvoice(parsed),
        model,
      };
    } catch {
      lastStatus = 503;
      continue;
    }
  }

  return {
    ok: false,
    status: lastStatus === 429 ? 429 : 503,
    error: 'El servicio de lectura con IA está ocupado en este momento. Intenta de nuevo en unos segundos.',
  };
}
