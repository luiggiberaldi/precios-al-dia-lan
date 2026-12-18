import { useEffect, useState } from 'react';
import { getNubeLicense, subscribeNubeLicense } from '../nube/nubeLicense';
import { evaluatePlanFeatures } from '../config/planFeatures';

export function usePlanFeatures() {
    const [license, setLicense] = useState(getNubeLicense);
    useEffect(() => subscribeNubeLicense(setLicense), []);
    return {
        license,
        ...evaluatePlanFeatures(license),
    };
}
