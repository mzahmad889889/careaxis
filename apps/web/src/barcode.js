import JsBarcode from 'jsbarcode';

// Code 128 is widely supported by laboratory label scanners. The quiet zone (margin)
// is kept at 10 modules on each side, as the symbology requires.
export const MODULE_PX=2;
export const barcodeOptions={format:'CODE128B',displayValue:false,width:MODULE_PX,height:56,margin:10*MODULE_PX,background:'#ffffff',lineColor:'#000000'};

/** Renders a machine-readable barcode into an <svg> element. */
export function renderBarcode(svg,value){JsBarcode(svg,value,barcodeOptions);}

/** Returns the raw bar/space module pattern ("1" = bar) without rendering, for verification. */
export function encodeBarcode(value){
 const target={};
 JsBarcode(target,value,{format:barcodeOptions.format});
 return target.encodings.map(e=>e.data).join('');
}
