import React, { useRef, useState } from 'react';
import { Camera, X, Barcode, CheckCircle, Plus, Sparkles, Tag, Percent, AlertTriangle } from 'lucide-react';
import { useProductContext } from '../../../context/ProductContext';
import CustomSelect from '../../CustomSelect';
import { showToast } from '../../Toast';
import BarcodeDuplicateHint from '../BarcodeDuplicateHint';
import SimilarNameHint from '../SimilarNameHint';
import SmartImage from '../../SmartImage';
import AutoPhotoGallery from './AutoPhotoGallery';

const EMPTY_MATCHES = [];

export default function ProductIdentitySection({
    editingId = null,
    image, setImage,
    name, setName,
    barcode, setBarcode,
    category, setCategory,
    categories = EMPTY_MATCHES,
    ivaMode, setIvaMode,
    handleImageUpload,
    isSearchingImage = false,
    selectingImageUri = '',
    handleAutoSearchImage,
    imageMatches = EMPTY_MATCHES,
    setImageMatches,
    handleSelectImage,
}) {
    const fileInputRef = useRef(null);
    const ctx = useProductContext() || {};
    const setCategories = ctx.setCategories;

    const [isAddingCategory, setIsAddingCategory] = useState(false);
    const [newCategoryName, setNewCategoryName] = useState('');

    const handleAddCategory = () => {
        if (!newCategoryName.trim()) return;
        const catId = newCategoryName.trim().toLowerCase().replace(/\s+/g, '_');
        if (typeof setCategories === 'function') {
            setCategories((prev) => {
                if (prev.find((c) => c.id === catId)) return prev;
                return [...prev, { id: catId, label: newCategoryName.trim(), icon: '◆', color: 'emerald' }];
            });
        }
        setCategory(catId);
        setIsAddingCategory(false);
        setNewCategoryName('');
    };

    const normalizedCategories = (Array.isArray(categories) ? categories : [])
        .map((c) => (typeof c === 'string' ? { id: c, label: c } : c))
        .filter((c) => c && c.id !== 'todos');

    return (
        <section className="space-y-3.5" aria-label="Identidad del producto">
            {/* Foto compacta + Nombre en horizontal */}
            <div className="flex items-start gap-3">
                <div className="shrink-0 flex flex-col gap-1.5">
                    <div
                        role="button"
                        tabIndex={0}
                        onClick={() => fileInputRef.current?.click()}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                fileInputRef.current?.click();
                            }
                        }}
                        aria-label="Subir foto local del producto"
                        className="w-[84px] h-[84px] bg-surface-50 dark:bg-surface-800 border-2 border-dashed border-surface-300 dark:border-surface-700 rounded-2xl flex flex-col items-center justify-center cursor-pointer hover:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 transition-colors relative overflow-hidden p-1.5 text-center"
                    >
                        {image ? (
                            <SmartImage
                                src={image}
                                product={{ image }}
                                alt={name || 'Foto del producto'}
                                className="w-full h-full object-cover rounded-xl"
                                fallbackIcon={
                                    <div className="w-full h-full flex flex-col items-center justify-center text-amber-600 dark:text-amber-400 bg-amber-50/70 dark:bg-amber-950/30 rounded-xl px-1">
                                        <AlertTriangle size={18} className="mb-0.5 shrink-0" aria-hidden="true" />
                                        <span className="text-[9px] font-extrabold leading-tight">Foto caída</span>
                                    </div>
                                }
                            />
                        ) : (
                            <>
                                <Camera size={20} className="text-surface-400 mb-1" aria-hidden="true" />
                                <span className="text-[10px] font-bold text-surface-500 leading-tight">Subir foto</span>
                            </>
                        )}
                        <input
                            type="file"
                            ref={fileInputRef}
                            className="hidden"
                            accept="image/*"
                            onChange={handleImageUpload}
                            aria-label="Seleccionar archivo de imagen"
                        />
                        {image && (
                            <button
                                type="button"
                                aria-label="Quitar foto"
                                onClick={(e) => { e.stopPropagation(); setImage(''); }}
                                className="absolute top-1 right-1 min-w-7 min-h-7 w-7 h-7 bg-black/70 hover:bg-black/85 text-white rounded-full flex items-center justify-center cursor-pointer"
                            >
                                <X size={13} aria-hidden="true" />
                            </button>
                        )}
                    </div>

                    {typeof handleAutoSearchImage === 'function' && (
                        <button
                            type="button"
                            disabled={isSearchingImage || Boolean(selectingImageUri)}
                            onClick={() => {
                                const cleanName = String(name || '').trim();
                                const cleanCode = String(barcode || '').replace(/\D/g, '');
                                if (cleanName.length < 2 && cleanCode.length < 8) {
                                    showToast('Escribe el nombre del producto o escanea su código de barras para buscar la foto', 'warning');
                                    return;
                                }
                                handleAutoSearchImage(cleanName, { barcode: cleanCode });
                            }}
                            className="min-h-[44px] px-2.5 rounded-xl border border-brand/35 dark:border-brand/45 bg-brand/10 dark:bg-brand/15 hover:bg-brand/20 text-brand-dark dark:text-brand text-[11px] font-black uppercase tracking-wide flex items-center justify-center gap-1 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 disabled:opacity-60"
                        >
                            {isSearchingImage ? (
                                <span className="animate-spin rounded-full h-3.5 w-3.5 border-2 border-brand border-t-transparent" />
                            ) : (
                                <Sparkles size={13} aria-hidden="true" />
                            )}
                            <span>{isSearchingImage ? 'Buscando' : 'Auto-foto'}</span>
                        </button>
                    )}
                </div>

                {/* Nombre principal */}
                <div className="flex-1 min-w-0">
                    <label htmlFor="product-name-input" className="text-xs font-bold text-surface-500 dark:text-surface-400 ml-1 mb-1 block uppercase tracking-wide">
                        Nombre del Artículo
                    </label>
                    <div className="relative">
                        <input
                            id="product-name-input"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            autoFocus
                            placeholder="Ej: Harina PAN 1kg"
                            className="w-full min-h-[44px] bg-surface-50 dark:bg-surface-800 px-3.5 py-2.5 pr-10 rounded-xl font-bold text-surface-800 dark:text-white border border-surface-200 dark:border-surface-700 outline-none focus-visible:ring-2 focus-visible:ring-brand/50 capitalize text-sm sm:text-base transition-all"
                        />
                        {name && name.trim().length >= 3 && (
                            <CheckCircle size={18} aria-hidden="true" className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-500" />
                        )}
                    </div>
                    <SimilarNameHint name={name} exceptId={editingId} />
                </div>
            </div>

            {/* Galería de resultados auto-foto */}
            <AutoPhotoGallery
                productName={name}
                barcode={barcode}
                matches={imageMatches}
                isSearching={isSearchingImage}
                selectingUri={selectingImageUri}
                onSearch={handleAutoSearchImage}
                onSelect={handleSelectImage}
                onClose={() => setImageMatches?.([])}
            />

            {/* Código de barras + Categoría */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                    <label htmlFor="product-barcode-input" className="text-xs font-bold text-surface-500 dark:text-surface-400 ml-1 mb-1 block uppercase tracking-wide">
                        Cód. de Barras Base (Opcional)
                    </label>
                    <div className="relative">
                        <input
                            id="product-barcode-input"
                            value={barcode}
                            onChange={(e) => setBarcode(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                            placeholder="Ej: 7591111222233"
                            className="w-full min-h-[44px] bg-surface-50 dark:bg-surface-800 px-3.5 py-2.5 pl-10 rounded-xl font-mono font-bold text-surface-800 dark:text-white border border-surface-200 dark:border-surface-700 outline-none focus-visible:ring-2 focus-visible:ring-brand/50 text-sm"
                        />
                        <Barcode size={17} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-surface-400" />
                    </div>
                    <BarcodeDuplicateHint barcode={barcode} exceptId={editingId} />
                </div>

                <div>
                    <div className="flex justify-between items-center mb-1">
                        <label className="text-xs font-bold text-surface-500 dark:text-surface-400 ml-1 block uppercase tracking-wide flex items-center gap-1">
                            <Tag size={11} aria-hidden="true" /> Categoría
                        </label>
                        {typeof setCategories === 'function' && (
                            <button
                                type="button"
                                onClick={() => setIsAddingCategory(!isAddingCategory)}
                                className="min-h-[28px] text-[10px] font-bold text-brand hover:text-brand-dark flex items-center gap-1 bg-brand-light dark:bg-surface-800 px-2 py-0.5 rounded-lg transition-colors cursor-pointer"
                            >
                                {isAddingCategory ? <X size={12} aria-hidden="true" /> : <Plus size={12} aria-hidden="true" />}
                                {isAddingCategory ? 'Cancelar' : 'Nueva'}
                            </button>
                        )}
                    </div>
                    {isAddingCategory ? (
                        <div className="flex gap-2">
                            <input
                                autoFocus
                                value={newCategoryName}
                                onChange={(e) => setNewCategoryName(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && handleAddCategory()}
                                placeholder="Nombre de categoría..."
                                aria-label="Nueva categoría"
                                className="flex-1 min-h-[44px] bg-surface-50 dark:bg-surface-800 px-3 py-2 rounded-xl font-bold text-surface-800 dark:text-white border border-surface-200 dark:border-surface-700 outline-none focus-visible:ring-2 focus-visible:ring-brand/50 text-sm"
                            />
                            <button
                                type="button"
                                onClick={handleAddCategory}
                                disabled={!newCategoryName.trim()}
                                className="min-h-[44px] bg-brand hover:bg-brand-dark text-white px-4 rounded-xl font-bold disabled:opacity-50 transition-colors text-xs cursor-pointer"
                            >
                                Guardar
                            </button>
                        </div>
                    ) : (
                        <CustomSelect
                            value={category}
                            onChange={setCategory}
                            buttonClassName="min-h-[44px] border border-surface-200 dark:border-surface-700"
                            options={normalizedCategories.map((c) => ({ value: c.id, label: c.label }))}
                        />
                    )}
                </div>
            </div>

            {/* IVA del Producto */}
            <div>
                <span id="iva-product-label" className="text-xs font-bold text-surface-500 dark:text-surface-400 ml-1 mb-1.5 flex items-center gap-1 uppercase tracking-wide">
                    <Percent size={11} aria-hidden="true" /> IVA del Producto
                </span>
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby="iva-product-label">
                    {[
                        { id: '', label: 'General', desc: 'Tasa de Ajustes' },
                        { id: 'exento', label: 'Exento', desc: '0% sin impuesto' },
                    ].map((opt) => {
                        const selected = (ivaMode || '') === opt.id;
                        return (
                            <button
                                key={opt.id || 'general'}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() => setIvaMode(opt.id)}
                                className={`min-h-[44px] flex items-center justify-between px-3.5 py-2 rounded-xl border-2 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 ${
                                    selected
                                        ? 'border-brand bg-brand-light/70 dark:bg-surface-800 text-brand-dark dark:text-brand'
                                        : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 text-surface-600 dark:text-surface-300 hover:border-surface-300'
                                }`}
                            >
                                <span className="text-xs font-black uppercase">{opt.label}</span>
                                <span className="text-[10px] font-semibold opacity-75">{opt.desc}</span>
                            </button>
                        );
                    })}
                </div>
            </div>
        </section>
    );
}
