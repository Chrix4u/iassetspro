/** Image marker eligibility is shared by the API and explorer; no image is certified by annotation. */
type VisualSource={visualType:string;sourceProvider?:string|null};
export function isIllustrativeVisual(visual:VisualSource):boolean {
 return visual.sourceProvider==='specialist_ai'&&['ai_realistic','technical_2d','exploded'].includes(visual.visualType);
}
export function supportsVisualMarkers(visual:VisualSource|null|undefined):boolean {
 return Boolean(visual&&(visual.visualType==='photo'||(visual.visualType==='technical_2d'&&visual.sourceProvider==='uploaded')||isIllustrativeVisual(visual)));
}
