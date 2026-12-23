/** Which tab a key moves to, or null when the key is not for the tab list. */
export function nextTab(key,at,count,rtl=false){
 if(!count)return null;
 const forward=rtl?'ArrowLeft':'ArrowRight',back=rtl?'ArrowRight':'ArrowLeft';
 if(key===forward)return (at+1)%count;
 if(key===back)return (at-1+count)%count;
 if(key==='Home')return 0;
 if(key==='End')return count-1;
 return null;
}
