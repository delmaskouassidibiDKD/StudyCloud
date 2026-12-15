var Wg=Object.defineProperty;var jg=(d,h,S)=>h in d?Wg(d,h,{enumerable:!0,configurable:!0,writable:!0,value:S}):d[h]=S;var sh=(d,h,S)=>jg(d,typeof h!="symbol"?h+"":h,S);import{a as Hg}from"./vendor-react-ku8NPoP3.js";import{c as Gr}from"./vendor-pdf-DyF6_B0i.js";function Kg(d,h){for(var S=0;S<h.length;S++){const O=h[S];if(typeof O!="string"&&!Array.isArray(O)){for(const E in O)if(E!=="default"&&!(E in d)){const U=Object.getOwnPropertyDescriptor(O,E);U&&Object.defineProperty(d,E,U.get?U:{enumerable:!0,get:()=>O[E]})}}}return Object.freeze(Object.defineProperty(d,Symbol.toStringTag,{value:"Module"}))}var Io={},Rn={},oh;function Fh(){if(oh)return Rn;oh=1,Object.defineProperty(Rn,"__esModule",{value:!0}),Rn.baseAssetPath=void 0;const h=typeof window<"u"&&typeof window.document<"u"?window.document.currentScript:null;let S="/";return h&&(S=h.src.replace(/#.*$/,"").replace(/\?.*$/,"").replace(/\/[^/]+$/,"/")),Rn.baseAssetPath=S,Rn}var Bn={},uh;function Jo(){if(uh)return Bn;uh=1,Object.defineProperty(Bn,"__esModule",{value:!0}),Bn.defaultModelFetcher=void 0;const d=h=>fetch(h).then(S=>S.arrayBuffer());return Bn.defaultModelFetcher=d,Bn}var Wi={},Mn={},lh;function jn(){if(lh)return Mn;lh=1,Object.defineProperty(Mn,"__esModule",{value:!0}),Mn.log=void 0;const d=h=>S=>{console.log(`VAD | ${h} >`,S)};return Mn.log={error:d("error"),debug:d("debug"),warn:d("warn")},Mn}var Dn={},dh;function gs(){if(dh)return Dn;dh=1,Object.defineProperty(Dn,"__esModule",{value:!0}),Dn.Message=void 0;var d;return(function(h){h.AudioFrame="AUDIO_FRAME",h.SpeechStart="SPEECH_START",h.VADMisfire="VAD_MISFIRE",h.SpeechEnd="SPEECH_END",h.SpeechStop="SPEECH_STOP",h.SpeechRealStart="SPEECH_REAL_START",h.FrameProcessed="FRAME_PROCESSED"})(d||(Dn.Message=d={})),Dn}var ph;function eu(){if(ph)return Wi;ph=1,Object.defineProperty(Wi,"__esModule",{value:!0}),Wi.FrameProcessor=Wi.validateOptions=Wi.defaultFrameProcessorOptions=void 0;const d=jn(),h=gs();Wi.defaultFrameProcessorOptions={positiveSpeechThreshold:.3,negativeSpeechThreshold:.25,preSpeechPadMs:800,redemptionMs:1400,minSpeechMs:400,submitUserSpeechOnPause:!1};function S(N){(N.positiveSpeechThreshold<0||N.positiveSpeechThreshold>1)&&d.log.error("positiveSpeechThreshold should be a number between 0 and 1"),(N.negativeSpeechThreshold<0||N.negativeSpeechThreshold>N.positiveSpeechThreshold)&&d.log.error("negativeSpeechThreshold should be between 0 and positiveSpeechThreshold"),N.preSpeechPadMs<0&&d.log.error("preSpeechPadMs should be positive"),N.redemptionMs<0&&d.log.error("redemptionMs should be positive"),N.minSpeechMs<0&&d.log.error("minSpeechMs should be positive")}Wi.validateOptions=S;const O=N=>{const z=N.reduce((q,W)=>(q.push(q.at(-1)+W.length),q),[0]),x=new Float32Array(z.at(-1));return N.forEach((q,W)=>{const ee=z[W];x.set(q,ee)}),x};function E(N,z){const x=Math.floor(N.redemptionMs/z),q=Math.floor(N.preSpeechPadMs/z),W=Math.floor(N.minSpeechMs/z);return{redemptionFrames:x,preSpeechPadFrames:q,minSpeechFrames:W}}class U{constructor(z,x,q,W){this.modelProcessFunc=z,this.modelResetFunc=x,this.options=q,this.msPerFrame=W,this.speaking=!1,this.redemptionCounter=0,this.speechFrameCount=0,this.active=!1,this.speechRealStartFired=!1,this.setOptions=ae=>{this.options={...this.options,...ae};const{redemptionFrames:ue,preSpeechPadFrames:xe,minSpeechFrames:ye}=E(this.options,this.msPerFrame);this.redemptionFrames=ue,this.preSpeechPadFrames=xe,this.minSpeechFrames=ye},this.reset=()=>{this.speaking=!1,this.speechRealStartFired=!1,this.audioBuffer=[],this.modelResetFunc(),this.redemptionCounter=0,this.speechFrameCount=0},this.pause=ae=>{this.active=!1,this.options.submitUserSpeechOnPause?this.endSegment(ae):this.reset()},this.resume=()=>{this.active=!0},this.endSegment=ae=>{const ue=this.audioBuffer;this.audioBuffer=[];const xe=this.speaking;if(this.reset(),xe)if(ue.reduce((le,ce)=>ce.isSpeech?le+1:le,0)>=this.minSpeechFrames){const le=O(ue.map(ce=>ce.frame));ae({msg:h.Message.SpeechEnd,audio:le})}else ae({msg:h.Message.VADMisfire});return{}},this.process=async(ae,ue)=>{if(!this.active)return;const xe=await this.modelProcessFunc(ae),ye=xe.isSpeech>=this.options.positiveSpeechThreshold;if(ue({probs:xe,msg:h.Message.FrameProcessed,frame:ae}),this.audioBuffer.push({frame:ae,isSpeech:ye}),ye&&(this.speechFrameCount++,this.redemptionCounter=0),ye&&!this.speaking&&(this.speaking=!0,ue({msg:h.Message.SpeechStart})),this.speaking&&this.speechFrameCount===this.minSpeechFrames&&!this.speechRealStartFired&&(this.speechRealStartFired=!0,ue({msg:h.Message.SpeechRealStart})),xe.isSpeech<this.options.negativeSpeechThreshold&&this.speaking&&++this.redemptionCounter>=this.redemptionFrames){this.redemptionCounter=0,this.speechFrameCount=0,this.speaking=!1,this.speechRealStartFired=!1;const le=this.audioBuffer;if(this.audioBuffer=[],le.reduce((be,Ge)=>Ge.isSpeech?be+1:be,0)>=this.minSpeechFrames){const be=O(le.map(Ge=>Ge.frame));ue({msg:h.Message.SpeechEnd,audio:be})}else ue({msg:h.Message.VADMisfire})}if(!this.speaking){for(;this.audioBuffer.length>this.preSpeechPadFrames;)this.audioBuffer.shift();this.speechFrameCount=0}},this.audioBuffer=[];const{redemptionFrames:ee,preSpeechPadFrames:Q,minSpeechFrames:Y}=E(this.options,this.msPerFrame);this.redemptionFrames=ee,this.preSpeechPadFrames=Q,this.minSpeechFrames=Y,this.reset()}}return Wi.FrameProcessor=U,Wi}var ji={},Ao={exports:{}};/*!
 * ONNX Runtime Web v1.31.1
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License.
 */var ch;function Zg(){return ch||(ch=1,(function(d,h){var S=(()=>{var O=Object.defineProperty,E=Object.getOwnPropertyDescriptor,U=Object.getOwnPropertyNames,N=Object.prototype.hasOwnProperty,z=(e=>typeof Gr<"u"?Gr:typeof Proxy<"u"?new Proxy(e,{get:(t,r)=>(typeof Gr<"u"?Gr:t)[r]}):e)(function(e){if(typeof Gr<"u")return Gr.apply(this,arguments);throw Error('Dynamic require of "'+e+'" is not supported')}),x=(e,t,r)=>()=>{if(r)throw r[0];try{return e&&(t=e(e=0)),t}catch(i){throw r=[i],i}},q=(e,t)=>{for(var r in t)O(e,r,{get:t[r],enumerable:!0})},W=(e,t,r,i)=>{if(t&&typeof t=="object"||typeof t=="function")for(let a of U(t))!N.call(e,a)&&a!==r&&O(e,a,{get:()=>t[a],enumerable:!(i=E(t,a))||i.enumerable});return e},ee=e=>W(O({},"__esModule",{value:!0}),e),Q,Y,ae,ue,xe,ye,le,ce=x(()=>{"use strict";Q=new Map,Y=[],ae=new WeakMap,ue=(e,t,r)=>{if(t&&typeof t.init=="function"&&typeof t.createInferenceSessionHandler=="function"){let i=Q.get(e);if(i===void 0)Q.set(e,{backend:t,priority:r});else{if(i.priority>r)return;if(i.priority===r&&i.backend!==t)throw new Error(`cannot register backend "${e}" using priority ${r}`)}if(r>=0){let a=Y.indexOf(e);a!==-1&&Y.splice(a,1);for(let n=0;n<Y.length;n++)if(Q.get(Y[n]).priority<=r){Y.splice(n,0,e);return}Y.push(e)}return}throw new TypeError("not a valid backend")},xe=async e=>{let t=Q.get(e);if(!t)return"backend not found.";if(t.initialized)return t.backend;if(t.aborted)return t.error;{let r=!!t.initPromise;try{if(!r){let i=t.backend,a=ae.get(i);t.initPromise=a?a.then(async()=>i.init(e),async()=>i.init(e)):i.init(e),ae.set(i,t.initPromise)}return await t.initPromise,t.initialized=!0,t.backend}catch(i){return r||(t.error=`${i}`,t.aborted=!0),t.error}finally{delete t.initPromise}}},ye=async e=>{let t=e.executionProviders||[],r=t.map(u=>typeof u=="string"?u:u.name),i=r.length===0?Y:r,a,n=[],s=new Set;for(let u of i){let l=await xe(u);typeof l=="string"?n.push({name:u,err:l}):(a||(a=l),a===l&&s.add(u))}if(!a)throw new Error(`no available backend found. ERR: ${n.map(u=>`[${u.name}] ${u.err}`).join(", ")}`);for(let{name:u,err:l}of n)r.includes(u)&&console.warn(`removing requested execution provider "${u}" from session options because it is not available: ${l}`);let o=t.filter(u=>s.has(typeof u=="string"?u:u.name));return[a,new Proxy(e,{get:(u,l)=>l==="executionProviders"?o:Reflect.get(u,l)})]},le=async()=>{let e=[];for(let r of Y){if(typeof Q.get(r).backend.createLoraAdapterHandler!="function")continue;let i=await xe(r);if(typeof i!="string")return i;e.push({name:r,err:i})}let t=e.length===0?"":` ERR: ${e.map(r=>`[${r.name}] ${r.err}`).join(", ")}`;throw new Error(`no available backend supports LoRA adapters.${t}`)}}),be=x(()=>{"use strict";ce()}),Ge,re=x(()=>{"use strict";Ge="1.31.1"}),Te,we,et=x(()=>{"use strict";re(),Te="warning",we={wasm:{},webgl:{},webgpu:{},versions:{common:Ge},set logLevel(e){if(e!==void 0){if(typeof e!="string"||["verbose","info","warning","error","fatal"].indexOf(e)===-1)throw new Error(`Unsupported logging level: ${e}`);Te=e}},get logLevel(){return Te}},Object.defineProperty(we,"logLevel",{enumerable:!0})}),ge,Re=x(()=>{"use strict";et(),ge=we}),Ye,Xt,ut,tt,je,Ze,yt=x(()=>{"use strict";et(),Ye=(e,t)=>{(typeof we.trace>"u"?!we.wasm.trace:!we.trace)||console.timeStamp(`${e}::ORT::${t}`)},Xt=(e,t)=>{var a;let r=((a=new Error().stack)==null?void 0:a.split(/\r\n|\r|\n/g))||[],i=!1;for(let n=0;n<r.length;n++){if(i&&!r[n].includes("TRACE_FUNC")){let s=`FUNC_${e}::${r[n].trim().split(" ")[1]}`;t&&(s+=`::${t}`),Ye("CPU",s);return}r[n].includes("TRACE_FUNC")&&(i=!0)}},ut=e=>{(typeof we.trace>"u"?!we.wasm.trace:!we.trace)||Xt("BEGIN",e)},tt=e=>{(typeof we.trace>"u"?!we.wasm.trace:!we.trace)||Xt("END",e)},je=e=>{(typeof we.trace>"u"?!we.wasm.trace:!we.trace)||console.time(`ORT::${e}`)},Ze=e=>{(typeof we.trace>"u"?!we.wasm.trace:!we.trace)||console.timeEnd(`ORT::${e}`)}}),lr,Ne=x(()=>{"use strict";ce(),yt(),lr=class Vh{constructor(t,r){this.backend=t,this.handler=r}static async create(t){if(ut(),typeof t!="string"&&!(t instanceof Uint8Array))throw new TypeError("Unexpected argument[0]: must be 'path' or 'buffer'.");let r=await le(),i=await r.createLoraAdapterHandler(t);return tt(),new Vh(r,i)}async release(){return this.handler.dispose()}}}),Kt,ri,dr=x(()=>{"use strict";Kt=(e,t)=>{let r=typeof document<"u"?document.createElement("canvas"):new OffscreenCanvas(1,1);r.width=e.dims[3],r.height=e.dims[2];let i=r.getContext("2d");if(i!=null){let a,n;(t==null?void 0:t.tensorLayout)!==void 0&&t.tensorLayout==="NHWC"?(a=e.dims[2],n=e.dims[3]):(a=e.dims[3],n=e.dims[2]);let s=(t==null?void 0:t.format)!==void 0?t.format:"RGB",o=t==null?void 0:t.norm,u,l;o===void 0||o.mean===void 0?u=[255,255,255,255]:typeof o.mean=="number"?u=[o.mean,o.mean,o.mean,o.mean]:(u=[o.mean[0],o.mean[1],o.mean[2],0],o.mean[3]!==void 0&&(u[3]=o.mean[3])),o===void 0||o.bias===void 0?l=[0,0,0,0]:typeof o.bias=="number"?l=[o.bias,o.bias,o.bias,o.bias]:(l=[o.bias[0],o.bias[1],o.bias[2],0],o.bias[3]!==void 0&&(l[3]=o.bias[3]));let c=n*a,m=0,g=c,b=c*2,w=-1;s==="RGBA"?(m=0,g=c,b=c*2,w=c*3):s==="RGB"?(m=0,g=c,b=c*2):s==="RBG"&&(m=0,b=c,g=c*2);for(let I=0;I<n;I++)for(let R=0;R<a;R++){let T=(e.data[m++]-l[0])*u[0],v=(e.data[g++]-l[1])*u[1],M=(e.data[b++]-l[2])*u[2],D=w===-1?255:(e.data[w++]-l[3])*u[3];i.fillStyle="rgba("+T+","+v+","+M+","+D+")",i.fillRect(R,I,1,1)}if("toDataURL"in r)return r.toDataURL();throw new Error("toDataURL is not supported")}else throw new Error("Can not access image data")},ri=(e,t)=>{let r=typeof document<"u"?document.createElement("canvas").getContext("2d"):new OffscreenCanvas(1,1).getContext("2d"),i;if(r!=null){let a,n,s;(t==null?void 0:t.tensorLayout)!==void 0&&t.tensorLayout==="NHWC"?(a=e.dims[2],n=e.dims[1],s=e.dims[3]):(a=e.dims[3],n=e.dims[2],s=e.dims[1]);let o=t!==void 0&&t.format!==void 0?t.format:"RGB",u=t==null?void 0:t.norm,l,c;u===void 0||u.mean===void 0?l=[255,255,255,255]:typeof u.mean=="number"?l=[u.mean,u.mean,u.mean,u.mean]:(l=[u.mean[0],u.mean[1],u.mean[2],255],u.mean[3]!==void 0&&(l[3]=u.mean[3])),u===void 0||u.bias===void 0?c=[0,0,0,0]:typeof u.bias=="number"?c=[u.bias,u.bias,u.bias,u.bias]:(c=[u.bias[0],u.bias[1],u.bias[2],0],u.bias[3]!==void 0&&(c[3]=u.bias[3]));let m=n*a;if(t!==void 0&&(t.format!==void 0&&s===4&&t.format!=="RGBA"||s===3&&t.format!=="RGB"&&t.format!=="BGR"))throw new Error("Tensor format doesn't match input tensor dims");let g=4,b=0,w=1,I=2,R=3,T=0,v=m,M=m*2,D=-1;o==="RGBA"?(T=0,v=m,M=m*2,D=m*3):o==="RGB"?(T=0,v=m,M=m*2):o==="RBG"&&(T=0,M=m,v=m*2),i=r.createImageData(a,n);for(let P=0;P<n*a;b+=g,w+=g,I+=g,R+=g,P++)i.data[b]=(e.data[T++]-c[0])*l[0],i.data[w]=(e.data[v++]-c[1])*l[1],i.data[I]=(e.data[M++]-c[2])*l[2],i.data[R]=D===-1?255:(e.data[D++]-c[3])*l[3]}else throw new Error("Can not access image data");return i}}),nr,Tt,Bt,fr,Cr,hr,ct=x(()=>{"use strict";ii(),nr=(e,t)=>{if(e===void 0)throw new Error("Image buffer must be defined");if(t.height===void 0||t.width===void 0)throw new Error("Image height and width must be defined");if(t.tensorLayout==="NHWC")throw new Error("NHWC Tensor layout is not supported yet");let{height:r,width:i}=t,a=t.norm??{mean:255,bias:0},n,s;typeof a.mean=="number"?n=[a.mean,a.mean,a.mean,a.mean]:n=[a.mean[0],a.mean[1],a.mean[2],a.mean[3]??255],typeof a.bias=="number"?s=[a.bias,a.bias,a.bias,a.bias]:s=[a.bias[0],a.bias[1],a.bias[2],a.bias[3]??0];let o=t.format!==void 0?t.format:"RGBA",u=t.tensorFormat!==void 0&&t.tensorFormat!==void 0?t.tensorFormat:"RGB",l=r*i,c=u==="RGBA"?new Float32Array(l*4):new Float32Array(l*3),m=4,g=0,b=1,w=2,I=3,R=0,T=l,v=l*2,M=-1;o==="RGB"&&(m=3,g=0,b=1,w=2,I=-1),u==="RGBA"?M=l*3:u==="RBG"?(R=0,v=l,T=l*2):u==="BGR"&&(v=0,T=l,R=l*2);for(let D=0;D<l;D++,g+=m,w+=m,b+=m,I+=m)c[R++]=(e[g]+s[0])/n[0],c[T++]=(e[b]+s[1])/n[1],c[v++]=(e[w]+s[2])/n[2],M!==-1&&I!==-1&&(c[M++]=(e[I]+s[3])/n[3]);return u==="RGBA"?new wt("float32",c,[1,4,r,i]):new wt("float32",c,[1,3,r,i])},Tt=async(e,t)=>{let r=typeof HTMLImageElement<"u"&&e instanceof HTMLImageElement,i=typeof ImageData<"u"&&e instanceof ImageData,a=typeof ImageBitmap<"u"&&e instanceof ImageBitmap,n=typeof e=="string",s,o=t??{},u=()=>{if(typeof document<"u")return document.createElement("canvas");if(typeof OffscreenCanvas<"u")return new OffscreenCanvas(1,1);throw new Error("Canvas is not supported")},l=c=>typeof HTMLCanvasElement<"u"&&c instanceof HTMLCanvasElement||c instanceof OffscreenCanvas?c.getContext("2d"):null;if(r){let c=u();c.width=e.width,c.height=e.height;let m=l(c);if(m!=null){let g=e.height,b=e.width;if(t!==void 0&&t.resizedHeight!==void 0&&t.resizedWidth!==void 0&&(g=t.resizedHeight,b=t.resizedWidth),t!==void 0){if(o=t,t.tensorFormat!==void 0)throw new Error("Image input config format must be RGBA for HTMLImageElement");o.tensorFormat="RGBA",o.height=g,o.width=b}else o.tensorFormat="RGBA",o.height=g,o.width=b;m.drawImage(e,0,0),s=m.getImageData(0,0,b,g).data}else throw new Error("Can not access image data")}else if(i){let c,m;if(t!==void 0&&t.resizedWidth!==void 0&&t.resizedHeight!==void 0?(c=t.resizedHeight,m=t.resizedWidth):(c=e.height,m=e.width),t!==void 0&&(o=t),o.format="RGBA",o.height=c,o.width=m,t!==void 0){let g=u();g.width=m,g.height=c;let b=l(g);if(b!=null)b.putImageData(e,0,0),s=b.getImageData(0,0,m,c).data;else throw new Error("Can not access image data")}else s=e.data}else if(a){if(t===void 0)throw new Error("Please provide image config with format for Imagebitmap");let c=u();c.width=e.width,c.height=e.height;let m=l(c);if(m!=null){let g=e.height,b=e.width;return m.drawImage(e,0,0,b,g),s=m.getImageData(0,0,b,g).data,o.height=g,o.width=b,nr(s,o)}else throw new Error("Can not access image data")}else{if(n)return new Promise((c,m)=>{let g=u(),b=l(g);if(!e||!b)return m();let w=new Image;w.crossOrigin="Anonymous",w.src=e,w.onload=()=>{g.width=w.width,g.height=w.height,b.drawImage(w,0,0,g.width,g.height);let I=b.getImageData(0,0,g.width,g.height);o.height=g.height,o.width=g.width,c(nr(I.data,o))}});throw new Error("Input data provided is not supported - aborted tensor creation")}if(s!==void 0)return nr(s,o);throw new Error("Input data provided is not supported - aborted tensor creation")},Bt=(e,t)=>{let{width:r,height:i,download:a,dispose:n}=t,s=[1,i,r,4];return new wt({location:"texture",type:"float32",texture:e,dims:s,download:a,dispose:n})},fr=(e,t)=>{let{dataType:r,dims:i,download:a,dispose:n}=t;return new wt({location:"gpu-buffer",type:r??"float32",gpuBuffer:e,dims:i,download:a,dispose:n})},Cr=(e,t)=>{let{dataType:r,dims:i,download:a,dispose:n}=t;return new wt({location:"ml-tensor",type:r??"float32",mlTensor:e,dims:i,download:a,dispose:n})},hr=(e,t,r)=>new wt({location:"cpu-pinned",type:e,data:t,dims:r??[t.length]})}),vt,Ut,sr,pt,ft=x(()=>{"use strict";vt=new Map([["float32",Float32Array],["uint8",Uint8Array],["int8",Int8Array],["uint16",Uint16Array],["int16",Int16Array],["int32",Int32Array],["bool",Uint8Array],["float64",Float64Array],["uint32",Uint32Array],["int4",Uint8Array],["uint4",Uint8Array]]),Ut=new Map([[Float32Array,"float32"],[Uint8Array,"uint8"],[Int8Array,"int8"],[Uint16Array,"uint16"],[Int16Array,"int16"],[Int32Array,"int32"],[Float64Array,"float64"],[Uint32Array,"uint32"]]),sr=!1,pt=()=>{if(!sr){sr=!0;let e=typeof BigInt64Array<"u"&&BigInt64Array.from,t=typeof BigUint64Array<"u"&&BigUint64Array.from,r=globalThis.Float16Array,i=typeof r<"u"&&r.from;e&&(vt.set("int64",BigInt64Array),Ut.set(BigInt64Array,"int64")),t&&(vt.set("uint64",BigUint64Array),Ut.set(BigUint64Array,"uint64")),i?(vt.set("float16",r),Ut.set(r,"float16")):vt.set("float16",Uint16Array)}}}),Qt,mr,Qi=x(()=>{"use strict";ii(),Qt=e=>{let t=1;for(let r=0;r<e.length;r++){let i=e[r];if(typeof i!="number"||!Number.isSafeInteger(i))throw new TypeError(`dims[${r}] must be an integer, got: ${i}`);if(i<0)throw new RangeError(`dims[${r}] must be a non-negative integer, got: ${i}`);t*=i}return t},mr=(e,t)=>{switch(e.location){case"cpu":return new wt(e.type,e.data,t);case"cpu-pinned":return new wt({location:"cpu-pinned",data:e.data,type:e.type,dims:t});case"texture":return new wt({location:"texture",texture:e.texture,type:e.type,dims:t});case"gpu-buffer":return new wt({location:"gpu-buffer",gpuBuffer:e.gpuBuffer,type:e.type,dims:t});case"ml-tensor":return new wt({location:"ml-tensor",mlTensor:e.mlTensor,type:e.type,dims:t});default:throw new Error(`tensorReshape: tensor location ${e.location} is not supported`)}}}),wt,ii=x(()=>{"use strict";dr(),ct(),ft(),Qi(),wt=class{constructor(e,t,r){pt();let i,a;if(typeof e=="object"&&"location"in e)switch(this.dataLocation=e.location,i=e.type,a=e.dims,e.location){case"cpu-pinned":{let s=vt.get(i);if(!s)throw new TypeError(`unsupported type "${i}" to create tensor from pinned buffer`);if(!(e.data instanceof s))throw new TypeError(`buffer should be of type ${s.name}`);this.cpuData=e.data;break}case"texture":{if(i!=="float32")throw new TypeError(`unsupported type "${i}" to create tensor from texture`);this.gpuTextureData=e.texture,this.downloader=e.download,this.disposer=e.dispose;break}case"gpu-buffer":{if(i!=="float32"&&i!=="float16"&&i!=="int32"&&i!=="int64"&&i!=="uint32"&&i!=="uint8"&&i!=="bool"&&i!=="uint4"&&i!=="int4")throw new TypeError(`unsupported type "${i}" to create tensor from gpu buffer`);this.gpuBufferData=e.gpuBuffer,this.downloader=e.download,this.disposer=e.dispose;break}case"ml-tensor":{if(i!=="float32"&&i!=="float16"&&i!=="int32"&&i!=="int64"&&i!=="uint32"&&i!=="uint64"&&i!=="int8"&&i!=="uint8"&&i!=="bool"&&i!=="uint4"&&i!=="int4")throw new TypeError(`unsupported type "${i}" to create tensor from MLTensor`);this.mlTensorData=e.mlTensor,this.downloader=e.download,this.disposer=e.dispose;break}default:throw new Error(`Tensor constructor: unsupported location '${this.dataLocation}'`)}else{let s,o;if(typeof e=="string")if(i=e,o=r,e==="string"){if(!Array.isArray(t))throw new TypeError("A string tensor's data must be a string array.");s=t}else{let u=vt.get(e);if(u===void 0)throw new TypeError(`Unsupported tensor type: ${e}.`);if(Array.isArray(t)){if(e==="float16"&&u===Uint16Array||e==="uint4"||e==="int4")throw new TypeError(`Creating a ${e} tensor from number array is not supported. Please use ${u.name} as data.`);e==="uint64"||e==="int64"?s=u.from(t,BigInt):s=u.from(t)}else if(t instanceof u)s=t;else if(t instanceof Uint8ClampedArray)if(e==="uint8")s=Uint8Array.from(t);else throw new TypeError("A Uint8ClampedArray tensor's data must be type of uint8");else if(e==="float16"&&t instanceof Uint16Array&&u!==Uint16Array)s=new globalThis.Float16Array(t.buffer,t.byteOffset,t.length);else throw new TypeError(`A ${i} tensor's data must be type of ${u}`)}else if(o=t,Array.isArray(e)){if(e.length===0)throw new TypeError("Tensor type cannot be inferred from an empty array.");let u=typeof e[0];if(u==="string")i="string",s=e;else if(u==="boolean")i="bool",s=Uint8Array.from(e);else throw new TypeError(`Invalid element type of data array: ${u}.`)}else if(e instanceof Uint8ClampedArray)i="uint8",s=Uint8Array.from(e);else{let u=Ut.get(e.constructor);if(u===void 0)throw new TypeError(`Unsupported type for tensor data: ${e.constructor}.`);i=u,s=e}if(o===void 0)o=[s.length];else if(!Array.isArray(o))throw new TypeError("A tensor's dims must be a number array");a=o,this.cpuData=s,this.dataLocation="cpu"}let n=Qt(a);if(this.cpuData&&n!==this.cpuData.length&&!((i==="uint4"||i==="int4")&&Math.ceil(n/2)===this.cpuData.length))throw new Error(`Tensor's size(${n}) does not match data length(${this.cpuData.length}).`);this.type=i,this.dims=a,this.size=n}static async fromImage(e,t){return Tt(e,t)}static fromTexture(e,t){return Bt(e,t)}static fromGpuBuffer(e,t){return fr(e,t)}static fromMLTensor(e,t){return Cr(e,t)}static fromPinnedBuffer(e,t,r){return hr(e,t,r)}toDataURL(e){return Kt(this,e)}toImageData(e){return ri(this,e)}get data(){if(this.ensureValid(),!this.cpuData)throw new Error("The data is not on CPU. Use `getData()` to download GPU data to CPU, or use `texture` or `gpuBuffer` property to access the GPU data directly.");return this.cpuData}get location(){return this.dataLocation}get texture(){if(this.ensureValid(),!this.gpuTextureData)throw new Error("The data is not stored as a WebGL texture.");return this.gpuTextureData}get gpuBuffer(){if(this.ensureValid(),!this.gpuBufferData)throw new Error("The data is not stored as a WebGPU buffer.");return this.gpuBufferData}get mlTensor(){if(this.ensureValid(),!this.mlTensorData)throw new Error("The data is not stored as a WebNN MLTensor.");return this.mlTensorData}async getData(e){switch(this.ensureValid(),this.dataLocation){case"cpu":case"cpu-pinned":return this.data;case"texture":case"gpu-buffer":case"ml-tensor":{if(!this.downloader)throw new Error("The current tensor is not created with a specified data downloader.");if(this.isDownloading)throw new Error("The current tensor is being downloaded.");try{this.isDownloading=!0;let t=await this.downloader();return this.downloader=void 0,this.dataLocation="cpu",this.cpuData=t,e&&this.disposer&&(this.disposer(),this.disposer=void 0),t}finally{this.isDownloading=!1}}default:throw new Error(`cannot get data from location: ${this.dataLocation}`)}}dispose(){if(this.isDownloading)throw new Error("The current tensor is being downloaded.");this.disposer&&(this.disposer(),this.disposer=void 0),this.cpuData=void 0,this.gpuTextureData=void 0,this.gpuBufferData=void 0,this.mlTensorData=void 0,this.downloader=void 0,this.isDownloading=void 0,this.dataLocation="none"}ensureValid(){if(this.dataLocation==="none")throw new Error("The tensor is disposed.")}reshape(e){if(this.ensureValid(),this.downloader||this.disposer)throw new Error("Cannot reshape a tensor that owns GPU resource.");return mr(this,e)}}}),St,_r=x(()=>{"use strict";ii(),St=wt}),Yi,Xe=x(()=>{"use strict";ce(),Ne(),_r(),yt(),Yi=class qh{constructor(t,r){this.handler=t,this.backend=r}async run(t,r,i){ut(),je("InferenceSession.run");let a={},n={};if(typeof t!="object"||t===null||t instanceof St||Array.isArray(t))throw new TypeError("'feeds' must be an object that use input names as keys and OnnxValue as corresponding values.");let s=!0;if(typeof r=="object"){if(r===null)throw new TypeError("Unexpected argument[1]: cannot be null.");if(r instanceof St)throw new TypeError("'fetches' cannot be a Tensor");if(Array.isArray(r)){if(r.length===0)throw new TypeError("'fetches' cannot be an empty array.");s=!1;for(let c of r){if(typeof c!="string")throw new TypeError("'fetches' must be a string array or an object.");if(this.outputNames.indexOf(c)===-1)throw new RangeError(`'fetches' contains invalid output name: ${c}.`);a[c]=null}if(typeof i=="object"&&i!==null)n=i;else if(typeof i<"u")throw new TypeError("'options' must be an object.")}else{let c=!1,m=Object.getOwnPropertyNames(r);for(let g of this.outputNames)if(m.indexOf(g)!==-1){let b=r[g];(b===null||b instanceof St)&&(c=!0,s=!1,a[g]=b)}if(c){if(typeof i=="object"&&i!==null)n=i;else if(typeof i<"u")throw new TypeError("'options' must be an object.")}else n=r}}else if(typeof r<"u")throw new TypeError("Unexpected argument[1]: must be 'fetches' or 'options'.");for(let c of this.inputNames)if(typeof t[c]>"u")throw new Error(`input '${c}' is missing in 'feeds'.`);if(s)for(let c of this.outputNames)a[c]=null;let o;if(n.activeLoraAdapters!==void 0){if(!Array.isArray(n.activeLoraAdapters))throw new TypeError("'activeLoraAdapters' must be an array.");o=n.activeLoraAdapters.map(c=>{if(!(c instanceof lr))throw new TypeError("'activeLoraAdapters' must be an array of LoraAdapter objects.");if(c.backend!==this.backend)throw new Error("LoRA adapter was created by a different backend than the session.");return c.handler})}let u=await this.handler.run(t,a,n,o),l={};for(let c in u)if(Object.hasOwnProperty.call(u,c)){let m=u[c];m instanceof St?l[c]=m:l[c]=new St(m.type,m.data,m.dims)}return Ze("InferenceSession.run"),tt(),l}async release(){return this.handler.dispose()}static async create(t,r,i,a){ut(),je("InferenceSession.create");let n,s={};if(typeof t=="string"){if(n=t,typeof r=="object"&&r!==null)s=r;else if(typeof r<"u")throw new TypeError("'options' must be an object.")}else if(t instanceof Uint8Array){if(n=t,typeof r=="object"&&r!==null)s=r;else if(typeof r<"u")throw new TypeError("'options' must be an object.")}else if(t instanceof ArrayBuffer||typeof SharedArrayBuffer<"u"&&t instanceof SharedArrayBuffer){let c=t,m=0,g=t.byteLength;if(typeof r=="object"&&r!==null)s=r;else if(typeof r=="number"){if(m=r,!Number.isSafeInteger(m))throw new RangeError("'byteOffset' must be an integer.");if(m<0||m>=c.byteLength)throw new RangeError(`'byteOffset' is out of range [0, ${c.byteLength}).`);if(g=t.byteLength-m,typeof i=="number"){if(g=i,!Number.isSafeInteger(g))throw new RangeError("'byteLength' must be an integer.");if(g<=0||m+g>c.byteLength)throw new RangeError(`'byteLength' is out of range (0, ${c.byteLength-m}].`);if(typeof a=="object"&&a!==null)s=a;else if(typeof a<"u")throw new TypeError("'options' must be an object.")}else if(typeof i<"u")throw new TypeError("'byteLength' must be a number.")}else if(typeof r<"u")throw new TypeError("'options' must be an object.");n=new Uint8Array(c,m,g)}else throw new TypeError("Unexpected argument[0]: must be 'path' or 'buffer'.");let[o,u]=await ye(s),l=await o.createInferenceSessionHandler(n,u);return Ze("InferenceSession.create"),tt(),new qh(l,o)}startProfiling(){this.handler.startProfiling()}endProfiling(){this.handler.endProfiling()}get inputNames(){return this.handler.inputNames}get outputNames(){return this.handler.outputNames}get inputMetadata(){return this.handler.inputMetadata}get outputMetadata(){return this.handler.outputMetadata}}}),Ti,Ji=x(()=>{"use strict";Xe(),Ti=Yi}),Dr,mn=x(()=>{"use strict";Ne(),Dr=lr}),ai=x(()=>{"use strict"}),gn=x(()=>{"use strict"}),on=x(()=>{"use strict"}),un=x(()=>{"use strict"}),Ei={};q(Ei,{InferenceSession:()=>Ti,LoraAdapter:()=>Dr,TRACE:()=>Ye,TRACE_EVENT_BEGIN:()=>je,TRACE_EVENT_END:()=>Ze,TRACE_FUNC_BEGIN:()=>ut,TRACE_FUNC_END:()=>tt,Tensor:()=>St,env:()=>ge,registerBackend:()=>ue});var kt=x(()=>{"use strict";be(),Re(),Ji(),mn(),_r(),ai(),gn(),yt(),on(),un()}),Si=x(()=>{"use strict"}),Ta={};q(Ta,{default:()=>Ea});var ki,Ii,Ea,yn=x(()=>{"use strict";var e;Ff(),Yt(),li(),ki="ort-wasm-proxy-worker",Ii=((e=globalThis.self)==null?void 0:e.name)===ki,Ii&&(self.onmessage=t=>{let{type:r,in:i}=t.data;try{switch(r){case"init-wasm":Wr(i.wasm).then(()=>{fo(i).then(()=>{postMessage({type:r})},a=>{postMessage({type:r,err:a})})},a=>{postMessage({type:r,err:a})});break;case"init-ep":{let{epName:a,env:n}=i;ho(n,a).then(()=>{postMessage({type:r})},s=>{postMessage({type:r,err:s})});break}case"copy-from":{let{buffer:a}=i,n=is(a);postMessage({type:r,out:n});break}case"create":{let{model:a,options:n}=i;go(a,n).then(s=>{postMessage({type:r,out:s})},s=>{postMessage({type:r,err:s})});break}case"release":yo(i),postMessage({type:r});break;case"run":{let{sessionId:a,inputIndices:n,inputs:s,outputIndices:o,options:u}=i;bo(a,n,s,o,new Array(o.length).fill(null),u).then(l=>{l.some(c=>c[3]!=="cpu")?postMessage({type:r,err:"Proxy does not support non-cpu tensor location."}):postMessage({type:r,out:l},vo([...s,...l]))},l=>{postMessage({type:r,err:l})});break}case"end-profiling":_o(i),postMessage({type:r});break;default:}}catch(a){postMessage({type:r,err:a})}}),Ea=Ii?null:t=>new Worker(t??bt,{type:"classic",name:ki})}),ea,ta,bt,ni,Pr,Ai,ra,si,ia,oi,aa,ui,na,li=x(()=>{"use strict";Si(),ea=typeof location>"u"?void 0:location.origin,ta=()=>{var e,t;return typeof document<"u"?(e=document.currentScript)==null?void 0:e.src:typeof self<"u"?(t=self.location)==null?void 0:t.href:void 0},bt=ta(),ni=()=>{if(bt&&!bt.startsWith("blob:"))return bt.substring(0,bt.lastIndexOf("/")+1)},Pr=(e,t)=>{try{let r=t??bt;return(r?new URL(e,r):new URL(e)).origin===ea}catch{return!1}},Ai=(e,t)=>{let r=t??bt;try{return(r?new URL(e,r):new URL(e)).href}catch{return}},ra=(e,t)=>`${t??"./"}${e}`,si=async e=>{let t=await(await fetch(e,{credentials:"same-origin"})).blob();return URL.createObjectURL(t)},ia=async e=>(await import(e)).default,oi=(yn(),ee(Ta)).default,aa=async()=>{if(!bt)throw new Error("Failed to load proxy worker: cannot determine the script source URL.");if(Pr(bt))return[void 0,oi()];let e=await si(bt);return[e,oi(e)]},ui=void 0,na=async(e,t,r,i)=>{let a=ui&&!(e||t);if(a)if(bt)a=Pr(bt)||i&&!r;else if(i&&!r)a=!0;else throw new Error("cannot determine the script source URL.");if(a)return[void 0,ui];{let n="ort-wasm-simd-threaded.jsep.mjs",s=e??Ai(n,t),o=r&&s&&!Pr(s,t),u=o?await si(s):s??ra(n,t);return[o?u:void 0,await ia(u)]}}}),di,Ur,vr,pi,sa,Sa,ka,Wr,Ae,Yt=x(()=>{"use strict";li(),Ur=!1,vr=!1,pi=!1,sa=()=>{if(typeof SharedArrayBuffer>"u")return!1;try{return typeof MessageChannel<"u"&&new MessageChannel().port1.postMessage(new SharedArrayBuffer(1)),WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,5,4,1,3,1,1,10,11,1,9,0,65,0,254,16,2,0,26,11]))}catch{return!1}},Sa=()=>{try{return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,10,30,1,28,0,65,0,253,15,253,12,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,253,186,1,26,11]))}catch{return!1}},ka=()=>{try{return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,19,1,17,0,65,1,253,15,65,2,253,15,65,3,253,15,253,147,2,11]))}catch{return!1}},Wr=async e=>{if(Ur)return Promise.resolve();if(vr)throw new Error("multiple calls to 'initializeWebAssembly()' detected.");if(pi)throw new Error("previous call to 'initializeWebAssembly()' failed.");vr=!0;let t=e.initTimeout,r=e.numThreads;if(e.simd!==!1){if(e.simd==="relaxed"){if(!ka())throw new Error("Relaxed WebAssembly SIMD is not supported in the current environment.")}else if(!Sa())throw new Error("WebAssembly SIMD is not supported in the current environment.")}let i=sa();r>1&&!i&&(typeof self<"u"&&!self.crossOriginIsolated&&console.warn("env.wasm.numThreads is set to "+r+", but this will not work unless you enable crossOriginIsolated mode. See https://web.dev/cross-origin-isolation-guide/ for more info."),console.warn("WebAssembly multi-threading is not supported in the current environment. Falling back to single-threading."),e.numThreads=r=1);let a=e.wasmPaths,n=typeof a=="string"?a:void 0,s=a==null?void 0:a.mjs,o=(s==null?void 0:s.href)??s,u=a==null?void 0:a.wasm,l=(u==null?void 0:u.href)??u,c=e.wasmBinary,[m,g]=await na(o,n,r>1,!!c||!!l),b=!1,w=[];if(t>0&&w.push(new Promise(I=>{setTimeout(()=>{b=!0,I()},t)})),w.push(new Promise((I,R)=>{let T={numThreads:r};if(c)T.wasmBinary=c,T.locateFile=v=>v;else if(l||n)T.locateFile=v=>l??n+v;else if(o&&o.indexOf("blob:")!==0)T.locateFile=v=>new URL(v,o).href;else if(m){let v=ni();v&&(T.locateFile=M=>v+M)}g(T).then(v=>{vr=!1,Ur=!0,di=v,I(),m&&URL.revokeObjectURL(m)},v=>{vr=!1,pi=!0,R(v)})})),await Promise.race(w),b)throw new Error(`WebAssembly backend initializing failed due to timeout: ${t}ms`)},Ae=()=>{if(Ur&&di)return di;throw new Error("WebAssembly is not initialized yet.")}}),$t,jr,_e,Ci=x(()=>{"use strict";Yt(),$t=(e,t)=>{let r=Ae(),i=r.lengthBytesUTF8(e)+1,a=r._malloc(i);return r.stringToUTF8(e,a,i),t.push(a),a},jr=(e,t,r,i)=>{if(typeof e=="object"&&e!==null){if(r.has(e))throw new Error("Circular reference in options");r.add(e)}Object.entries(e).forEach(([a,n])=>{let s=t?t+a:a;if(typeof n=="object")jr(n,s+".",r,i);else if(typeof n=="string"||typeof n=="number")i(s,n.toString());else if(typeof n=="boolean")i(s,n?"1":"0");else throw new Error(`Can't handle extra config type: ${typeof n}`)})},_e=e=>{let t=Ae(),r=t.stackSave();try{let i=t.PTR_SIZE,a=t.stackAlloc(2*i);t._OrtGetLastError(a,a+i);let n=Number(t.getValue(a,i===4?"i32":"i64")),s=t.getValue(a+i,"*"),o=s?t.UTF8ToString(s):"";throw new Error(`${e} ERROR_CODE: ${n}, ERROR_MESSAGE: ${o}`)}finally{t.stackRestore(r)}}}),Ia,wn=x(()=>{"use strict";Yt(),Ci(),Ia=(e,t)=>{let r=Ae(),i=0,a=[],n=e||{};try{if((e==null?void 0:e.logSeverityLevel)===void 0)n.logSeverityLevel=2;else if(typeof e.logSeverityLevel!="number"||!Number.isInteger(e.logSeverityLevel)||e.logSeverityLevel<0||e.logSeverityLevel>4)throw new Error(`log severity level is not valid: ${e.logSeverityLevel}`);if((e==null?void 0:e.logVerbosityLevel)===void 0)n.logVerbosityLevel=0;else if(typeof e.logVerbosityLevel!="number"||!Number.isInteger(e.logVerbosityLevel))throw new Error(`log verbosity level is not valid: ${e.logVerbosityLevel}`);(e==null?void 0:e.terminate)===void 0&&(n.terminate=!1);let s=0;(e==null?void 0:e.tag)!==void 0&&(s=$t(e.tag,a)),i=r._OrtCreateRunOptions(n.logSeverityLevel,n.logVerbosityLevel,!!n.terminate,s),i===0&&_e("Can't create run options."),(e==null?void 0:e.extra)!==void 0&&jr(e.extra,"",new WeakSet,(o,u)=>{let l=$t(o,a),c=$t(u,a);r._OrtAddRunConfigEntry(i,l,c)!==0&&_e(`Can't set a run config entry: ${o} - ${u}.`)});for(let o of t)r._OrtRunOptionsAddActiveLoraAdapter(i,o)!==0&&_e("Can't add an active LoRA adapter.");return[i,a]}catch(s){throw i!==0&&r._OrtReleaseRunOptions(i),a.forEach(o=>r._free(o)),s}}}),Aa,Ca,oa,Jt,ua,Oa,bn=x(()=>{"use strict";Yt(),Ci(),Aa=e=>{switch(e){case"disabled":return 0;case"basic":return 1;case"extended":return 2;case"layout":return 3;case"all":return 99;default:throw new Error(`unsupported graph optimization level: ${e}`)}},Ca=e=>{switch(e){case"sequential":return 0;case"parallel":return 1;default:throw new Error(`unsupported execution mode: ${e}`)}},oa=e=>{e.extra||(e.extra={}),e.extra.session||(e.extra.session={});let t=e.extra.session;t.use_ort_model_bytes_directly||(t.use_ort_model_bytes_directly="1"),e.executionProviders&&e.executionProviders.some(r=>(typeof r=="string"?r:r.name)==="webgpu")&&(e.enableMemPattern=!1)},Jt=(e,t,r,i)=>{let a=$t(t,i),n=$t(r,i);Ae()._OrtAddSessionConfigEntry(e,a,n)!==0&&_e(`Can't set a session config entry: ${t} - ${r}.`)},ua=async(e,t,r)=>{let i=t.executionProviders;for(let a of i){let n=typeof a=="string"?a:a.name,s=[],o;switch(n){case"webnn":if(n="WEBNN",Jt(e,"session.disable_quant_qdq","1",r),Jt(e,"session.disable_qdq_constant_folding","1",r),typeof a!="string"){let g=a==null?void 0:a.deviceType;g&&Jt(e,"deviceType",g,r)}break;case"webgpu":if(n="JS",typeof a!="string"){let g=a;if(g!=null&&g.preferredLayout){if(g.preferredLayout!=="NCHW"&&g.preferredLayout!=="NHWC")throw new Error(`preferredLayout must be either 'NCHW' or 'NHWC': ${g.preferredLayout}`);Jt(e,"preferredLayout",g.preferredLayout,r)}}break;case"wasm":case"cpu":continue;default:throw new Error(`not supported execution provider: ${n}`)}let u=s.length,l=0,c=0;if(u>0){l=Ae()._malloc(u*Ae().PTR_SIZE),r.push(l),c=Ae()._malloc(u*Ae().PTR_SIZE),r.push(c);for(let g=0;g<u;g++)Ae().setValue(l+g*Ae().PTR_SIZE,s[g][0],"*"),Ae().setValue(c+g*Ae().PTR_SIZE,s[g][1],"*")}let m;if(o===void 0){let g=$t(n,r);m=await Ae()._OrtAppendExecutionProvider(e,g,l,c,u)}m!==0&&_e(`Can't append execution provider: ${n}.`)}},Oa=async e=>{let t=Ae(),r=0,i=[],a=e||{};oa(a);try{let n=Aa(a.graphOptimizationLevel??"all"),s=Ca(a.executionMode??"sequential"),o=typeof a.logId=="string"?$t(a.logId,i):0,u=a.logSeverityLevel??2;if(!Number.isInteger(u)||u<0||u>4)throw new Error(`log severity level is not valid: ${u}`);let l=a.logVerbosityLevel??0;if(!Number.isInteger(l)||l<0||l>4)throw new Error(`log verbosity level is not valid: ${l}`);let c=typeof a.optimizedModelFilePath=="string"?$t(a.optimizedModelFilePath,i):0;if(r=t._OrtCreateSessionOptions(n,!!a.enableCpuMemArena,!!a.enableMemPattern,s,!!a.enableProfiling,0,o,u,l,c),r===0&&_e("Can't create session options."),a.executionProviders&&await ua(r,a,i),a.enableGraphCapture!==void 0){if(typeof a.enableGraphCapture!="boolean")throw new Error(`enableGraphCapture must be a boolean value: ${a.enableGraphCapture}`);Jt(r,"enableGraphCapture",a.enableGraphCapture.toString(),i)}if(a.freeDimensionOverrides)for(let[m,g]of Object.entries(a.freeDimensionOverrides)){if(typeof m!="string")throw new Error(`free dimension override name must be a string: ${m}`);if(typeof g!="number"||!Number.isInteger(g)||g<0)throw new Error(`free dimension override value must be a non-negative integer: ${g}`);let b=$t(m,i);t._OrtAddFreeDimensionOverride(r,b,g)!==0&&_e(`Can't set a free dimension override: ${m} - ${g}.`)}return a.extra!==void 0&&jr(a.extra,"",new WeakSet,(m,g)=>{Jt(r,m,g,i)}),[r,i]}catch(n){throw r!==0&&t._OrtReleaseSessionOptions(r)!==0&&_e("Can't release session options."),i.forEach(s=>t._free(s)),n}}}),or,ur,jt,Oi,ci,gr,zi,la,Ce=x(()=>{"use strict";or=e=>{switch(e){case"int8":return 3;case"uint8":return 2;case"bool":return 9;case"int16":return 5;case"uint16":return 4;case"int32":return 6;case"uint32":return 12;case"float16":return 10;case"float32":return 1;case"float64":return 11;case"string":return 8;case"int64":return 7;case"uint64":return 13;case"int4":return 22;case"uint4":return 21;default:throw new Error(`unsupported data type: ${e}`)}},ur=e=>{switch(e){case 3:return"int8";case 2:return"uint8";case 9:return"bool";case 5:return"int16";case 4:return"uint16";case 6:return"int32";case 12:return"uint32";case 10:return"float16";case 1:return"float32";case 11:return"float64";case 8:return"string";case 7:return"int64";case 13:return"uint64";case 22:return"int4";case 21:return"uint4";default:throw new Error(`unsupported data type: ${e}`)}},jt=(e,t)=>{let r=[-1,4,1,1,2,2,4,8,-1,1,2,8,4,8,-1,-1,-1,-1,-1,-1,-1,.5,.5][e],i=typeof t=="number"?t:t.reduce((a,n)=>a*n,1);return r>0?Math.ceil(i*r):void 0},Oi=e=>{switch(e){case"float16":return typeof Float16Array<"u"?Float16Array:Uint16Array;case"float32":return Float32Array;case"uint8":return Uint8Array;case"int8":return Int8Array;case"uint16":return Uint16Array;case"int16":return Int16Array;case"int32":return Int32Array;case"bool":return Uint8Array;case"float64":return Float64Array;case"uint32":return Uint32Array;case"int64":return BigInt64Array;case"uint64":return BigUint64Array;default:throw new Error(`unsupported type: ${e}`)}},ci=e=>{switch(e){case"verbose":return 0;case"info":return 1;case"warning":return 2;case"error":return 3;case"fatal":return 4;default:throw new Error(`unsupported logging level: ${e}`)}},gr=e=>e==="float32"||e==="float16"||e==="int32"||e==="int64"||e==="uint32"||e==="uint8"||e==="bool"||e==="uint4"||e==="int4",zi=e=>e==="float32"||e==="float16"||e==="int32"||e==="int64"||e==="uint32"||e==="uint64"||e==="int8"||e==="uint8"||e==="bool"||e==="uint4"||e==="int4",la=e=>{switch(e){case"none":return 0;case"cpu":return 1;case"cpu-pinned":return 2;case"texture":return 3;case"gpu-buffer":return 4;case"ml-tensor":return 5;default:throw new Error(`unsupported data location: ${e}`)}}}),Or,Ri=x(()=>{"use strict";Si(),Or=async e=>{if(typeof e=="string"){let t=await fetch(e);if(!t.ok)throw new Error(`failed to load external data file: ${e}`);let r=t.headers.get("Content-Length"),i=r?parseInt(r,10):0;if(i<1073741824)return new Uint8Array(await t.arrayBuffer());{if(!t.body)throw new Error(`failed to load external data file: ${e}, no response body.`);let a=t.body.getReader(),n;try{n=new ArrayBuffer(i)}catch(o){if(o instanceof RangeError){let u=Math.ceil(i/65536);n=new WebAssembly.Memory({initial:u,maximum:u}).buffer}else throw o}let s=0;for(;;){let{done:o,value:u}=await a.read();if(o)break;let l=u.byteLength;new Uint8Array(n,s,l).set(u),s+=l}return new Uint8Array(n,0,i)}}else return e instanceof Blob?new Uint8Array(await e.arrayBuffer()):e instanceof Uint8Array?e:new Uint8Array(e)}}),za,da,pa,Lr,ca,$r,Ke,er=x(()=>{"use strict";Ce(),za=["V","I","W","E","F"],da=(e,t)=>{console.log(`[${za[e]},${new Date().toISOString()}]${t}`)},ca=(e,t)=>{pa=e,Lr=t},$r=(e,t)=>{let r=ci(e),i=ci(pa);r>=i&&da(r,typeof t=="function"?t():t)},Ke=(...e)=>{Lr&&$r(...e)}}),Bi,xr,Z,Tr,Ra,Mi,fi,Me=x(()=>{"use strict";Bi=class{static calcMatMulShape(e,t){return e[1]!==t[0]?void 0:[e[0],t[1]]}},xr=class{static calcShape(e,t,r=!1){let i=e.length,a=t.length;if(i===0)return t;if(a===0)return e;let n=Math.max(e.length,t.length),s=new Array(n);if(r){if(i<2||a<2)return;let o=Bi.calcMatMulShape([e[i-2],e[i-1]],[t[a-2],t[a-1]]);if(o===void 0)return;[s[n-2],s[n-1]]=o}for(let o=r?3:1;o<=n;o++){let u=i-o<0?1:e[i-o],l=a-o<0?1:t[a-o];if(u!==l&&u>1&&l>1)return;let c=Math.max(u,l);if(u&&l)s[n-o]=Math.max(u,l);else{if(c>1)return;s[n-o]=0}}return s}static isValidBroadcast(e,t){let r=e.length,i=t.length;if(r>i)return!1;for(let a=1;a<=r;a++)if(e[r-a]!==1&&e[r-a]!==t[i-a])return!1;return!0}},Z=class ps{static size(t){return ps.getSizeFromDimensionRange(t,0,t.length)}static convertShape(t,r=4){let i=t.length;if(i===0)return[];let a=new Array(i),n=i-1;for(;n>=0;){if(t[n]%r===0){a[n]=t[n]/r;break}if(r%t[n]!==0)throw new Error("cannot convert shape");a[n]=1,r/=t[n],n--}for(n--;n>=0;n--)a[n]=t[n];return a}static sizeFromDimension(t,r){if(r<0||r>t.length)throw new Error(`invalid dimension of ${r} for sizeFromDimension as Tensor has ${t.length} dimensions.`);return ps.getSizeFromDimensionRange(t,r,t.length)}static sizeToDimension(t,r){if(r<0||r>t.length)throw new Error(`invalid dimension of ${r} for sizeToDimension as Tensor has ${t.length} dimensions.`);return ps.getSizeFromDimensionRange(t,0,r)}static getSizeFromDimensionRange(t,r,i){let a=1;for(let n=r;n<i;n++){if(t[n]<0)throw new Error("cannot get valid size from specified dimension range. Most likely the range contains negative values in them.");a*=Number(t[n])}return a}static computeStrides(t){let r=t.length;if(r===0)return[];if(r===1)return[1];let i=new Array(r);i[r-1]=1,i[r-2]=t[r-1];for(let a=r-3;a>=0;--a)i[a]=i[a+1]*t[a+1];return i}static normalizeAxis(t,r){if(t<-r&&t>=r)throw new Error("unsupported axis for this operation.");return t<0?t+r:t}static normalizeAxes(t,r){return t.map(i=>this.normalizeAxis(i,r??t.length))}static sortBasedOnPerm(t,r){return r?r.map(i=>t[i]):t.slice().reverse()}static padShape(t,r){let i=t.length;return t.map((a,n)=>a+r[n]+r[n+i])}static areEqual(t,r){return t.length!==r.length?!1:t.every((i,a)=>i===r[a])}},Tr=class $a{static adjustPoolAttributes(t,r,i,a,n,s){if(!t&&i.length!==r.length-2)throw new Error("length of specified kernel shapes should be 2 less than length of input dimensions");if(t)for(let o=0;o<r.length-2;o++)o>=i.length?i.push(r[o+2]):i[o]=r[o+2];for(let o=0;o<i.length;o++)if(o<a.length){if(a[o]<0)throw new Error("strides should be greater than or equal to 1")}else a.push(1);for(let o=0;o<i.length;o++)if(o<n.length){if(n[o]<0)throw new Error("dilations should be greater than or equal to 1")}else n.push(1);for(let o=0;o<i.length*2;o++)if(o<s.length){if(s[o]<0)throw new Error("pad should be greater than or equal to 1")}else s.push(0);for(let o=0;o<i.length;o++){if(i[o]<=0)throw new Error("kernel shapes need to be greater than 0");if(s[o]>=i[o]||s[o+i.length]>=i[o])throw new Error("pads should be smaller than kernel")}}static adjustPadsBasedOnAutoPad(t,r,i,a,n,s,o){if(o){if(n.length!==2*(t.length-2))throw new Error("length of pads should be twice the length of data dimensions");if(r.length!==t.length-2)throw new Error("length of strides should be the length of data dimensions");if(a.length!==t.length-2)throw new Error("length of kernel shapes should be the length of data dimensions");for(let u=0;u<t.length-2;u++)$a.adjustPadAndReturnShape(t[u+(s?1:2)],r[u],i[u],a[u],n,u,u+t.length-2,o)}}static computePoolOutputShape(t,r,i,a,n,s,o,u=0){if(r.length<=0)throw new Error("input shape must be of size greater than 0");let l=[r[0],r[1]];return $a.computeShapeHelper(t,r,l,i,a,n,s,o,u),l}static computeConvOutputShape(t,r,i,a,n,s,o){if(t.length<=0||r.length<=0)throw new Error("invalid input tensor dims or invalid filter tensor dims");let u=[t[0],r[0]];return $a.computeShapeHelper(!1,t,u,i,a,n,s,o),u}static computeShapeHelper(t,r,i,a,n,s,o,u,l=0){if(t)for(let c=0;c<r.length-2;c++)i.push(1);else for(let c=0;c<r.length-2;c++)i.push($a.adjustPadAndReturnShape(r[c+2],a[c],n[c],s[c],o,c,c+r.length-2,u,l))}static computeOutputSize(t,r,i,a,n){let s=Math.floor(t/r)+1;return n===1&&(s=Math.ceil(t/r)+1,(s-1)*r>=i+a&&(s-=1)),s}static adjustPadAndReturnShape(t,r,i,a,n,s,o,u,l=0){let c=i*(a-1)+1;if(u&&u!=="NOTSET")switch(u){case"VALID":return n[s]=0,n[o]=0,$a.computeOutputSize(t-c,r,t,0,l);case"SAME_LOWER":case"SAME_UPPER":if(i!==1)throw new Error("Dilation not supported for SAME_UPPER or SAME_LOWER");{let m=(Math.floor((t+r-1)/r)-1)*r+a-t;return n[s]=Math.floor(u==="SAME_LOWER"?(m+1)/2:m/2),n[o]=m-n[s],$a.computeOutputSize(t+n[s]+n[o]-c,r,t,n[s],l)}default:throw new Error("Unsupported AutoPad type")}else return $a.computeOutputSize(t+n[s]+n[o]-c,r,t,n[s],l)}},Ra=class{static getShapeOfGemmResult(e,t,r,i,a){if(e.length!==2||r.length!==2)throw new Error("shape need to be of size 2");let n,s,o;t?(n=e[1],s=e[0]):(n=e[0],s=e[1]);let u=-1;if(i?(o=r[0],u=1):(o=r[1],u=0),r[u]!==s)throw new Error("dimension mismatch");if(n<=0||o<=0||s<=0)throw new Error("invalid shape specified");if(a&&!xr.isValidBroadcast(a,[n,o]))throw new Error("gemm: invalid bias shape for broadcast");return[n,o,s]}},Mi=-34028234663852886e22,fi=34028234663852886e22}),hi,Di=x(()=>{"use strict";Ce(),hi=(e,t)=>new(Oi(t))(e)}),Pi,pr,Vt,Nr,Hr,Kr,mi,Fr,Zr,zr,Er,Ba=x(()=>{"use strict";Ce(),er(),Pi=new Map([["float32",32],["float16",16],["int32",32],["uint32",32],["int64",64],["uint64",64],["int8",8],["uint8",8],["int4",4],["uint4",4]]),pr=(e,t)=>{if(t==="int32")return e;let r=Pi.get(t);if(!r)throw new Error(`WebNN backend does not support data type: ${t}`);let i=r/8;if(e.byteLength%i!==0)throw new Error(`Invalid Uint8Array length - must be a multiple of ${i}.`);let a=e.byteLength/i,n=new(Oi(t))(e.buffer,e.byteOffset,a);switch(t){case"int64":case"uint64":{let s=new Int32Array(a);for(let o=0;o<a;o++){let u=n[o];if(u>2147483647n||u<-2147483648n)throw new Error("Can not convert int64 data to int32 - value out of range.");s[o]=Number(u)}return new Uint8Array(s.buffer)}case"int8":case"uint8":case"uint32":{if(t==="uint32"&&n.some(o=>o>2147483647))throw new Error("Can not convert uint32 data to int32 - value out of range.");let s=Int32Array.from(n,Number);return new Uint8Array(s.buffer)}default:throw new Error(`Unsupported data conversion from ${t} to 'int32'`)}},Vt=(e,t)=>{if(t==="int32")return e;if(e.byteLength%4!==0)throw new Error("Invalid Uint8Array length - must be a multiple of 4 (int32).");let r=e.byteLength/4,i=new Int32Array(e.buffer,e.byteOffset,r);switch(t){case"int64":{let a=BigInt64Array.from(i,BigInt);return new Uint8Array(a.buffer)}case"uint64":{if(i.some(n=>n<0))throw new Error("Can not convert int32 data to uin64 - negative value found.");let a=BigUint64Array.from(i,BigInt);return new Uint8Array(a.buffer)}case"int8":{if(i.some(n=>n<-128||n>127))throw new Error("Can not convert int32 data to int8 - value out of range.");let a=Int8Array.from(i,Number);return new Uint8Array(a.buffer)}case"uint8":{if(i.some(a=>a<0||a>255))throw new Error("Can not convert int32 data to uint8 - value out of range.");return Uint8Array.from(i,Number)}case"uint32":{if(i.some(n=>n<0))throw new Error("Can not convert int32 data to uint32 - negative value found.");let a=Uint32Array.from(i,Number);return new Uint8Array(a.buffer)}default:throw new Error(`Unsupported data conversion from 'int32' to ${t}`)}},Nr=1,Hr=()=>Nr++,Kr=new Map([["int8","int32"],["uint8","int32"],["uint32","int32"],["int64","int32"]]),mi=(e,t)=>{let r=Pi.get(e);if(!r)throw new Error(`WebNN backend does not support data type: ${e}`);return t.length>0?Math.ceil(t.reduce((i,a)=>i*a)*r/8):0},Fr=class{constructor(e){this.isDataConverted=!1;let{sessionId:t,context:r,tensor:i,dataType:a,shape:n,fallbackDataType:s}=e;this.sessionId=t,this.mlContext=r,this.mlTensor=i,this.dataType=a,this.tensorShape=n,this.fallbackDataType=s}get tensor(){return this.mlTensor}get type(){return this.dataType}get fallbackType(){return this.fallbackDataType}get shape(){return this.tensorShape}get byteLength(){return mi(this.dataType,this.tensorShape)}destroy(){Ke("verbose",()=>"[WebNN] TensorWrapper.destroy"),this.mlTensor.destroy()}write(e){this.mlContext.writeTensor(this.mlTensor,e)}async read(e){if(this.fallbackDataType){let t=await this.mlContext.readTensor(this.mlTensor),r=Vt(new Uint8Array(t),this.dataType);if(e){(e instanceof ArrayBuffer?new Uint8Array(e):new Uint8Array(e.buffer,e.byteOffset,e.byteLength)).set(r);return}else return new Uint8Array(r).buffer}else return e?this.mlContext.readTensor(this.mlTensor,e):this.mlContext.readTensor(this.mlTensor)}canReuseTensor(e,t,r){return this.mlContext===e&&this.dataType===t&&this.tensorShape.length===r.length&&this.tensorShape.every((i,a)=>i===r[a])}setIsDataConverted(e){this.isDataConverted=e}},Zr=class{constructor(e,t){this.tensorManager=e,this.wrapper=t}get tensorWrapper(){return this.wrapper}releaseTensor(){this.tensorWrapper&&(this.tensorManager.releaseTensor(this.tensorWrapper),this.wrapper=void 0)}async ensureTensor(e,t,r,i){let a=this.tensorManager.getMLContext(e),n=this.tensorManager.getMLOpSupportLimits(e),s;if(!(n!=null&&n.input.dataTypes.includes(t))){if(s=Kr.get(t),!s||!(n!=null&&n.input.dataTypes.includes(s)))throw new Error(`WebNN backend does not support data type: ${t}`);Ke("verbose",()=>`[WebNN] TensorIdTracker.ensureTensor: fallback dataType from ${t} to ${s}`)}if(this.wrapper){if(this.wrapper.canReuseTensor(a,t,r))return this.wrapper.tensor;if(i){if(this.wrapper.byteLength!==mi(t,r))throw new Error("Unable to copy data to tensor with different size.");this.activeUpload=new Uint8Array(await this.wrapper.read())}this.tensorManager.releaseTensor(this.wrapper)}let o=typeof MLTensorUsage>"u"?void 0:MLTensorUsage.READ|MLTensorUsage.WRITE;return this.wrapper=await this.tensorManager.getCachedTensor(e,t,r,o,!0,!0,s),i&&this.activeUpload&&(this.wrapper.write(this.activeUpload),this.activeUpload=void 0),this.wrapper.tensor}upload(e){let t=e;if(this.wrapper){if(this.wrapper.fallbackType)if(this.wrapper.fallbackType==="int32")t=pr(e,this.wrapper.type),this.wrapper.setIsDataConverted(!0);else throw new Error(`Unsupported fallback data type: ${this.wrapper.fallbackType}`);if(e.byteLength===this.wrapper.byteLength){this.wrapper.write(t);return}else Ke("verbose",()=>"Data size does not match tensor size. Releasing tensor."),this.releaseTensor()}this.activeUpload?this.activeUpload.set(t):this.activeUpload=new Uint8Array(t)}async download(e){var t,r;if(this.activeUpload){let i=(t=this.wrapper)!=null&&t.isDataConverted?Vt(this.activeUpload,(r=this.wrapper)==null?void 0:r.type):this.activeUpload;if(e){e instanceof ArrayBuffer?new Uint8Array(e).set(i):new Uint8Array(e.buffer,e.byteOffset,e.byteLength).set(i);return}else return i.buffer}if(!this.wrapper)throw new Error("Tensor has not been created.");return e?this.wrapper.read(e):this.wrapper.read()}},zr=class{constructor(e){this.backend=e,this.tensorTrackersById=new Map,this.freeTensors=[],this.externalTensors=new Set}getMLContext(e){let t=this.backend.getMLContext(e);if(!t)throw new Error("MLContext not found for session.");return t}getMLOpSupportLimits(e){return this.backend.getMLOpSupportLimits(e)}reserveTensorId(){let e=Hr();return this.tensorTrackersById.set(e,new Zr(this)),e}releaseTensorId(e){let t=this.tensorTrackersById.get(e);t&&(this.tensorTrackersById.delete(e),t.tensorWrapper&&this.releaseTensor(t.tensorWrapper))}async ensureTensor(e,t,r,i,a){Ke("verbose",()=>`[WebNN] TensorManager.ensureTensor {tensorId: ${t}, dataType: ${r}, shape: ${i}, copyOld: ${a}}`);let n=this.tensorTrackersById.get(t);if(!n)throw new Error("Tensor not found.");return n.ensureTensor(e,r,i,a)}upload(e,t){let r=this.tensorTrackersById.get(e);if(!r)throw new Error("Tensor not found.");r.upload(t)}async download(e,t){Ke("verbose",()=>`[WebNN] TensorManager.download {tensorId: ${e}, dstBuffer: ${t==null?void 0:t.byteLength}}`);let r=this.tensorTrackersById.get(e);if(!r)throw new Error("Tensor not found.");return r.download(t)}releaseTensorsForSession(e){for(let t of this.freeTensors)t.sessionId===e&&t.destroy();this.freeTensors=this.freeTensors.filter(t=>t.sessionId!==e)}registerTensor(e,t,r,i){let a=this.getMLContext(e),n=Hr(),s=new Fr({sessionId:e,context:a,tensor:t,dataType:r,shape:i});return this.tensorTrackersById.set(n,new Zr(this,s)),this.externalTensors.add(s),n}async getCachedTensor(e,t,r,i,a,n,s){let o=this.getMLContext(e);for(let[l,c]of this.freeTensors.entries())if(c.canReuseTensor(o,t,r)){Ke("verbose",()=>`[WebNN] Reusing tensor {dataType: ${t}, ${s?`fallbackDataType: ${s},`:""} shape: ${r}`);let m=this.freeTensors.splice(l,1)[0];return m.sessionId=e,m}Ke("verbose",()=>`[WebNN] MLContext.createTensor {dataType: ${t}, ${s?`fallbackDataType: ${s},`:""} shape: ${r}}`);let u=await o.createTensor({dataType:s??t,shape:r,dimensions:r,usage:i,writable:a,readable:n});return new Fr({sessionId:e,context:o,tensor:u,dataType:t,shape:r,fallbackDataType:s})}releaseTensor(e){this.externalTensors.has(e)&&this.externalTensors.delete(e),this.freeTensors.push(e)}},Er=(...e)=>new zr(...e)}),Xr,fa,Ui,Ma=x(()=>{"use strict";Ce(),Yt(),Di(),Ba(),er(),Xr=new Map([[1,"float32"],[10,"float16"],[6,"int32"],[12,"uint32"],[7,"int64"],[13,"uint64"],[22,"int4"],[21,"uint4"],[3,"int8"],[2,"uint8"],[9,"uint8"]]),fa=(e,t)=>{if(e===t)return!0;if(e===void 0||t===void 0)return!1;let r=Object.keys(e).sort(),i=Object.keys(t).sort();return r.length===i.length&&r.every((a,n)=>a===i[n]&&e[a]===t[a])},Ui=class{constructor(e){this.tensorManager=Er(this),this.mlContextBySessionId=new Map,this.sessionIdsByMLContext=new Map,this.mlContextCache=[],this.sessionGraphInputs=new Map,this.sessionGraphOutputs=new Map,this.temporaryGraphInputs=[],this.temporaryGraphOutputs=[],this.temporarySessionTensorIds=new Map,this.mlOpSupportLimitsBySessionId=new Map,ca(e.logLevel,!!e.debug)}get currentSessionId(){if(this.activeSessionId===void 0)throw new Error("No active session");return this.activeSessionId}onRunStart(e){Ke("verbose",()=>`[WebNN] onRunStart {sessionId: ${e}}`),this.activeSessionId=e}onRunEnd(e){Ke("verbose",()=>`[WebNN] onRunEnd {sessionId: ${e}}`);let t=this.temporarySessionTensorIds.get(e);if(t){for(let r of t)Ke("verbose",()=>`[WebNN] releasing temporary tensor {tensorId: ${r}}`),this.tensorManager.releaseTensorId(r);this.temporarySessionTensorIds.delete(e),this.activeSessionId=void 0}}async createMLContext(e){if(e instanceof GPUDevice){let r=this.mlContextCache.findIndex(i=>i.gpuDevice===e);if(r!==-1)return this.mlContextCache[r].mlContext;{let i=await navigator.ml.createContext(e);return this.mlContextCache.push({gpuDevice:e,mlContext:i}),i}}else if(e===void 0){let r=this.mlContextCache.findIndex(i=>i.options===void 0&&i.gpuDevice===void 0);if(r!==-1)return this.mlContextCache[r].mlContext;{let i=await navigator.ml.createContext();return this.mlContextCache.push({mlContext:i}),i}}let t=this.mlContextCache.findIndex(r=>fa(r.options,e));if(t!==-1)return this.mlContextCache[t].mlContext;{let r=await navigator.ml.createContext(e);return this.mlContextCache.push({options:e,mlContext:r}),r}}registerMLContext(e,t){this.mlContextBySessionId.set(e,t);let r=this.sessionIdsByMLContext.get(t);r||(r=new Set,this.sessionIdsByMLContext.set(t,r)),r.add(e),this.mlOpSupportLimitsBySessionId.has(e)||this.mlOpSupportLimitsBySessionId.set(e,t.opSupportLimits()),this.temporaryGraphInputs.length>0&&(this.sessionGraphInputs.set(e,this.temporaryGraphInputs),this.temporaryGraphInputs=[]),this.temporaryGraphOutputs.length>0&&(this.sessionGraphOutputs.set(e,this.temporaryGraphOutputs),this.temporaryGraphOutputs=[])}onReleaseSession(e){this.sessionGraphInputs.delete(e),this.sessionGraphOutputs.delete(e);let t=this.mlContextBySessionId.get(e);if(!t)return;this.tensorManager.releaseTensorsForSession(e),this.mlContextBySessionId.delete(e),this.mlOpSupportLimitsBySessionId.delete(e);let r=this.sessionIdsByMLContext.get(t);if(r.delete(e),r.size===0){this.sessionIdsByMLContext.delete(t);let i=this.mlContextCache.findIndex(a=>a.mlContext===t);i!==-1&&this.mlContextCache.splice(i,1)}}getMLContext(e){return this.mlContextBySessionId.get(e)}getMLOpSupportLimits(e){return this.mlOpSupportLimitsBySessionId.get(e)}reserveTensorId(){return this.tensorManager.reserveTensorId()}releaseTensorId(e){Ke("verbose",()=>`[WebNN] releaseTensorId {tensorId: ${e}}`),this.tensorManager.releaseTensorId(e)}async ensureTensor(e,t,r,i,a){let n=Xr.get(r);if(!n)throw new Error(`Unsupported ONNX data type: ${r}`);return this.tensorManager.ensureTensor(e??this.currentSessionId,t,n,i,a)}async createTemporaryTensor(e,t,r){Ke("verbose",()=>`[WebNN] createTemporaryTensor {onnxDataType: ${t}, shape: ${r}}`);let i=Xr.get(t);if(!i)throw new Error(`Unsupported ONNX data type: ${t}`);let a=this.tensorManager.reserveTensorId();await this.tensorManager.ensureTensor(e,a,i,r,!1);let n=this.temporarySessionTensorIds.get(e);return n?n.push(a):this.temporarySessionTensorIds.set(e,[a]),a}uploadTensor(e,t){if(!Ae().shouldTransferToMLTensor)throw new Error("Trying to upload to a MLTensor while shouldTransferToMLTensor is false");Ke("verbose",()=>`[WebNN] uploadTensor {tensorId: ${e}, data: ${t.byteLength}}`),this.tensorManager.upload(e,t)}async downloadTensor(e,t){return this.tensorManager.download(e,t)}createMLTensorDownloader(e,t){return async()=>{let r=await this.tensorManager.download(e);return hi(r,t)}}registerMLTensor(e,t,r,i){let a=Xr.get(r);if(!a)throw new Error(`Unsupported ONNX data type: ${r}`);let n=this.tensorManager.registerTensor(e,t,a,i);return Ke("verbose",()=>`[WebNN] registerMLTensor {tensor: ${t}, dataType: ${a}, dimensions: ${i}} -> {tensorId: ${n}}`),n}registerGraphInput(e){this.temporaryGraphInputs.push(e)}registerGraphOutput(e){this.temporaryGraphOutputs.push(e)}isGraphInput(e,t){let r=this.sessionGraphInputs.get(e);return r?r.includes(t):!1}isGraphOutput(e,t){let r=this.sessionGraphOutputs.get(e);return r?r.includes(t):!1}isGraphInputOutputTypeSupported(e,t,r=!0){let i=Xr.get(or(t)),a=this.mlOpSupportLimitsBySessionId.get(e);return typeof i>"u"?!1:r?!!(a!=null&&a.input.dataTypes.includes(i)):!!(a!=null&&a.output.dataTypes.includes(i))}flush(){}}}),Li=x(()=>{"use strict"}),qe,Rr,gi,Ve,yi,Fe,Ni,wi,ha,Da=x(()=>{"use strict";er(),Li(),qe=new Map([[64,250],[128,200],[256,200],[512,200],[2048,230],[4096,200],[8192,50],[16384,50],[32768,50],[65536,50],[131072,50],[262144,50],[524288,50],[1048576,50],[2097152,30],[4194304,20],[8388608,10],[12582912,10],[16777216,10],[26214400,15],[33554432,22],[44236800,2],[58982400,6],[67108864,6],[134217728,6],[167772160,6]]),Rr=[],gi=e=>Math.ceil(Number(e)/16)*16,Ve=e=>{for(let t=0;t<Rr.length;t++){let r=Rr[t];if(e<=r)return r}return Math.ceil(e/16)*16},yi=1,Fe=()=>yi++,Ni=async(e,t,r,i)=>{let a=gi(r),n=e.device.createBuffer({size:a,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});try{let s=e.getCommandEncoder();e.endComputePass(),s.copyBufferToBuffer(t,0,n,0,a),e.flush(),await n.mapAsync(GPUMapMode.READ);let o=n.getMappedRange();if(i){let u=i();return u.set(new Uint8Array(o,0,r)),u}else return new Uint8Array(o.slice(0,r))}finally{n.destroy()}},wi=class{constructor(e){this.backend=e,this.storageCache=new Map,this.freeBuffers=new Map,this.freeUniformBuffers=new Map,this.buffersPending=[],this.capturedPendingBuffers=new Map;for(let[t]of qe)Rr.push(t),this.freeBuffers.set(t,[]),this.freeUniformBuffers.set(t,[]);this.sessionCount=0}upload(e,t){let r=t.buffer,i=t.byteOffset,a=t.byteLength,n=gi(a),s=this.storageCache.get(e);if(!s)throw new Error("gpu data for uploading does not exist");if(Number(s.originalSize)!==a)throw new Error(`inconsistent data size. gpu data size=${s.originalSize}, data size=${a}`);if(n===a&&i%4===0)this.backend.device.queue.writeBuffer(s.gpuData.buffer,0,r,i,a);else{let o=new Uint8Array(n);o.set(t),this.backend.device.queue.writeBuffer(s.gpuData.buffer,0,o,0,n)}Ke("verbose",()=>`[WebGPU] GpuDataManager.upload(id=${e})`)}memcpy(e,t){let r=this.storageCache.get(e);if(!r)throw new Error("source gpu data for memcpy does not exist");let i=this.storageCache.get(t);if(!i)throw new Error("destination gpu data for memcpy does not exist");if(r.originalSize!==i.originalSize)throw new Error("inconsistent source and destination gpu data size");let a=gi(r.originalSize),n=this.backend.getCommandEncoder();this.backend.endComputePass(),n.copyBufferToBuffer(r.gpuData.buffer,0,i.gpuData.buffer,0,a)}registerExternalBuffer(e,t,r){let i;if(r){if(i=r[0],e===r[1])return Ke("verbose",()=>`[WebGPU] GpuDataManager.registerExternalBuffer(size=${t}) => id=${i}, buffer is the same, skip.`),i;if(this.backend.capturedCommandList.has(this.backend.currentSessionId))throw new Error(`Registering a different external buffer under graph capture mode is not supported yet.
             Please use the previous external buffer!`)}else i=Fe();return this.storageCache.set(i,{gpuData:{id:i,type:0,buffer:e},originalSize:t}),Ke("verbose",()=>`[WebGPU] GpuDataManager.registerExternalBuffer(size=${t}) => id=${i}, registered.`),i}unregisterExternalBuffer(e){e!==void 0&&(this.storageCache.delete(e),Ke("verbose",()=>`[WebGPU] GpuDataManager.unregisterExternalBuffer() => id=${e}`))}create(e,t=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST){let r=Ve(e),i,a=(t&GPUBufferUsage.STORAGE)===GPUBufferUsage.STORAGE,n=(t&GPUBufferUsage.UNIFORM)===GPUBufferUsage.UNIFORM;if(a||n){let o=(a?this.freeBuffers:this.freeUniformBuffers).get(r);o?o.length>0?i=o.pop():i=this.backend.device.createBuffer({size:r,usage:t}):i=this.backend.device.createBuffer({size:r,usage:t})}else i=this.backend.device.createBuffer({size:r,usage:t});let s={id:Fe(),type:0,buffer:i};return this.storageCache.set(s.id,{gpuData:s,originalSize:Number(e)}),Ke("verbose",()=>`[WebGPU] GpuDataManager.create(size=${e}) => id=${s.id}`),s}get(e){var t;return(t=this.storageCache.get(e))==null?void 0:t.gpuData}release(e){let t=typeof e=="bigint"?Number(e):e,r=this.storageCache.get(t);if(!r){if(this.storageCache.size===0)return 0;throw new Error("releasing data does not exist")}return Ke("verbose",()=>`[WebGPU] GpuDataManager.release(id=${t}), gpuDataId=${r.gpuData.id}`),this.storageCache.delete(t),this.buffersPending.push(r.gpuData.buffer),r.originalSize}async download(e,t){let r=this.storageCache.get(Number(e));if(!r)throw new Error("data does not exist");await Ni(this.backend,r.gpuData.buffer,r.originalSize,t)}refreshPendingBuffers(){if(this.buffersPending.length!==0)if(this.backend.sessionStatus==="default"){for(let e of this.buffersPending){let t=qe.get(e.size);if((e.usage&GPUBufferUsage.STORAGE)===GPUBufferUsage.STORAGE){let r=this.freeBuffers.get(e.size)||[];t===void 0||r.length>=t?e.destroy():r.push(e)}else if((e.usage&GPUBufferUsage.UNIFORM)===GPUBufferUsage.UNIFORM){let r=this.freeUniformBuffers.get(e.size)||[];t===void 0||r.length>=t?e.destroy():r.push(e)}else e.destroy()}this.buffersPending=[]}else{let e=this.capturedPendingBuffers.get(this.backend.currentSessionId);e||(e=[],this.capturedPendingBuffers.set(this.backend.currentSessionId,e));for(let t of this.buffersPending)e.push(t);this.buffersPending=[]}}dispose(){this.freeBuffers.forEach(e=>{e.forEach(t=>{t.destroy()})}),this.freeUniformBuffers.forEach(e=>{e.forEach(t=>{t.destroy()})}),this.storageCache.forEach(e=>{e.gpuData.buffer.destroy()}),this.capturedPendingBuffers.forEach(e=>{e.forEach(t=>{t.destroy()})}),this.storageCache=new Map,this.freeBuffers=new Map,this.freeUniformBuffers=new Map,this.capturedPendingBuffers=new Map}onCreateSession(){this.sessionCount+=1}onReleaseSession(e){let t=this.capturedPendingBuffers.get(e);t&&(t.forEach(r=>{r.destroy()}),this.capturedPendingBuffers.delete(e)),this.sessionCount-=1,this.sessionCount===0&&(Ke("warning",()=>"[WebGPU] Clearing webgpu buffer cache"),this.storageCache.forEach(r=>{r.gpuData.buffer.destroy()}),this.storageCache=new Map)}},ha=(...e)=>new wi(...e)}),Pa,He,xt=x(()=>{"use strict";Pa=class{constructor(e){Object.assign(this,e)}get cacheKey(){return this.key||(this.key=Object.getOwnPropertyNames(this).sort().map(e=>`${this[e]}`).join(";")),this.key}},He=e=>new Pa(e)}),Vr,bi,Ot,Mt,$e,_t,Ua,_i,f,y,A,$,k,j,te,F,K,X=x(()=>{"use strict";Ce(),Me(),Vr=64,bi=(e,t)=>{if(t===3)throw new Error("vec3 has same alignment as vec4, use vec4 instead");switch(Number(e)){case 10:return t>1?`vec${t}<f16>`:"f16";case 1:return t>1?`vec${t}<f32>`:"f32";case 6:return t>1?`vec${t}<i32>`:"i32";case 12:return t>1?`vec${t}<u32>`:"u32";case 7:if(t>1)throw new Error("currently not supported vecX of uint64 yet");return["vec2<u32>","i32"];case 13:if(t>1)throw new Error("currently not supported vecX of uint64 yet");return["vec2<u32>","u32"];case 9:if(t!==4)throw new Error("bool must be vec4");return["u32","vec4<bool>"];case 22:return"i32";case 21:return"u32";default:throw new Error(`Unknown data type: ${e}`)}},Ot=(e,t=1)=>{let r=bi(e,t);return typeof r=="string"?r:r[0]},Mt=(e,t=1)=>{let r=bi(e,t);return typeof r=="string"?r:r[1]},$e=(...e)=>{let t=[];return e.forEach(r=>{r.length!==0&&t.push({type:12,data:r},{type:12,data:Z.computeStrides(r)})}),t},_t=e=>e%4===0?4:e%2===0?2:1,Ua=(e="f32",t,r="0")=>!t||t===1?`${e}(${r})`:`vec${t}<${e}>(${r})`,_i=(e,t,r)=>e==="f32"?r:t===1?`f32(${r})`:`vec${t}<f32>(${r})`,f=(e,t)=>t===4?`(${e}.x + ${e}.y + ${e}.z + ${e}.w)`:t===2?`(${e}.x + ${e}.y)`:t===3?`(${e}.x + ${e}.y + ${e}.z)`:e,y=(e,t,r,i)=>e.startsWith("uniforms.")&&r>4?typeof t=="string"?i==="f16"?`${e}[(${t}) / 8][(${t}) % 8 / 4][(${t}) % 8 % 4]`:`${e}[(${t}) / 4][(${t}) % 4]`:i==="f16"?`${e}[${Math.floor(t/8)}][${Math.floor(t%8/4)}][${t%8%4}]`:`${e}[${Math.floor(t/4)}][${t%4}]`:r>1?`${e}[${t}]`:e,A=(e,t,r,i,a)=>{let n=typeof r=="number",s=n?r:r.length,o=[...new Array(s).keys()],u=s<2?"u32":s<=4?`vec${s}<u32>`:`array<u32, ${s}>`,l=bi(t,a),c=typeof l=="string"?l:l[1],m=typeof l=="string"?l:l[0],g={indices:u,value:c,storage:m,tensor:t},b=ie=>typeof ie=="string"?ie:`${ie}u`,w={offsetToIndices:!1,indicesToOffset:!1,broadcastedIndicesToOffset:!1,set:!1,setByIndices:!1,get:!1,getByIndices:!1},I=n?"uniforms.":"",R=`${I}${e}_shape`,T=`${I}${e}_strides`,v="";for(let ie=0;ie<s-1;ie++)v+=`
    let dim${ie} = current / ${y(T,ie,s)};
    let rest${ie} = current % ${y(T,ie,s)};
    indices[${ie}] = dim${ie};
    current = rest${ie};
    `;v+=`indices[${s-1}] = current;`;let M=s<2?"":`
  fn o2i_${e}(offset: u32) -> ${g.indices} {
    var indices: ${g.indices};
    var current = offset;
    ${v}
    return indices;
  }`,D=ie=>(w.offsetToIndices=!0,s<2?ie:`o2i_${e}(${ie})`),P=[];if(s>=2)for(let ie=s-1;ie>=0;ie--)P.push(`${y(T,ie,s)} * (indices[${ie}])`);let V=s<2?"":`
  fn i2o_${e}(indices: ${g.indices}) -> u32 {
    return ${P.join("+")};
  }`,H=ie=>(w.indicesToOffset=!0,s<2?ie:`i2o_${e}(${ie})`),J=(...ie)=>s===0?"0u":`${g.indices}(${ie.map(b).join(",")})`,se=(ie,Ie)=>s<2?`${ie}`:`${y(ie,Ie,s)}`,me=(ie,Ie,ze)=>s<2?`${ie}=${ze};`:`${y(ie,Ie,s)}=${ze};`,Oe={},ve=(ie,Ie)=>{w.broadcastedIndicesToOffset=!0;let ze=`${Ie.name}broadcastedIndicesTo${e}Offset`;if(ze in Oe)return`${ze}(${ie})`;let he=[];for(let At=s-1;At>=0;At--){let Dt=Ie.indicesGet("outputIndices",At+Ie.rank-s);he.push(`${se(T,At)} * (${Dt} % ${se(R,At)})`)}return Oe[ze]=`fn ${ze}(outputIndices: ${Ie.type.indices}) -> u32 {
             return ${he.length>0?he.join("+"):"0u"};
           }`,`${ze}(${ie})`},Ee=(ie,Ie)=>(()=>{if(g.storage===g.value)return`${e}[${ie}]=${Ie};`;if(g.storage==="vec2<u32>"&&g.value==="i32")return`${e}[${ie}]=vec2<u32>(u32(${Ie}), select(0u, 0xFFFFFFFFu, ${Ie} < 0));`;if(g.storage==="vec2<u32>"&&g.value==="u32")return`${e}[${ie}]=vec2<u32>(u32(${Ie}), 0u);`;if(g.storage==="u32"&&g.value==="vec4<bool>")return`${e}[${ie}]=dot(vec4<u32>(0x1, 0x100, 0x10000, 0x1000000), vec4<u32>(${Ie}));`;throw new Error(`not supported combination of storage type ${g.storage} and value type ${g.value} yet`)})(),it=ie=>(()=>{if(g.storage===g.value)return`${e}[${ie}]`;if(g.storage==="vec2<u32>"&&g.value==="i32")return`i32(${e}[${ie}].x)`;if(g.storage==="vec2<u32>"&&g.value==="u32")return`u32(${e}[${ie}].x)`;if(g.storage==="u32"&&g.value==="vec4<bool>")return`vec4<bool>(bool(${e}[${ie}] & 0xFFu), bool(${e}[${ie}] & 0xFF00u), bool(${e}[${ie}] & 0xFF0000u), bool(${e}[${ie}] & 0xFF000000u))`;throw new Error(`not supported combination of storage type ${g.storage} and value type ${g.value} yet`)})(),ot=s<2?"":`
  fn get_${e}ByIndices(indices: ${g.indices}) -> ${c} {
    return ${it(`i2o_${e}(indices)`)};
  }`,Le=s<2?"":(()=>{let ie=o.map(ze=>`d${ze}: u32`).join(", "),Ie=o.map(ze=>`d${ze}`).join(", ");return`
  fn get_${e}(${ie}) -> ${c} {
    return get_${e}ByIndices(${J(Ie)});
  }`})(),We=(...ie)=>{if(ie.length!==s)throw new Error(`indices length must be ${s}`);let Ie=ie.map(b).join(",");return s===0?it("0u"):s===1?it(Ie[0]):(w.get=!0,w.getByIndices=!0,w.indicesToOffset=!0,`get_${e}(${Ie})`)},at=ie=>s<2?it(ie):(w.getByIndices=!0,w.indicesToOffset=!0,`get_${e}ByIndices(${ie})`),De=s<2?"":`
  fn set_${e}ByIndices(indices: ${g.indices}, value: ${c}) {
    ${Ee(`i2o_${e}(indices)`,"value")}
  }`,Rt=s<2?"":(()=>{let ie=o.map(ze=>`d${ze}: u32`).join(", "),Ie=o.map(ze=>`d${ze}`).join(", ");return`
  fn set_${e}(${ie}, value: ${c}) {
    set_${e}ByIndices(${J(Ie)}, value);
  }`})();return{impl:()=>{let ie=[],Ie=!1;return w.offsetToIndices&&(ie.push(M),Ie=!0),w.indicesToOffset&&(ie.push(V),Ie=!0),w.broadcastedIndicesToOffset&&(Object.values(Oe).forEach(ze=>ie.push(ze)),Ie=!0),w.set&&(ie.push(Rt),Ie=!0),w.setByIndices&&(ie.push(De),Ie=!0),w.get&&(ie.push(Le),Ie=!0),w.getByIndices&&(ie.push(ot),Ie=!0),!n&&Ie&&ie.unshift(`const ${R} = ${g.indices}(${r.join(",")});`,`const ${T} = ${g.indices}(${Z.computeStrides(r).join(",")});`),ie.join(`
`)},type:g,offsetToIndices:D,indicesToOffset:H,broadcastedIndicesToOffset:ve,indices:J,indicesGet:se,indicesSet:me,set:(...ie)=>{if(ie.length!==s+1)throw new Error(`indices length must be ${s}`);let Ie=ie[s];if(typeof Ie!="string")throw new Error("value must be string");let ze=ie.slice(0,s).map(b).join(",");return s===0?Ee("0u",Ie):s===1?Ee(ze[0],Ie):(w.set=!0,w.setByIndices=!0,w.indicesToOffset=!0,`set_${e}(${ze}, ${Ie})`)},setByOffset:Ee,setByIndices:(ie,Ie)=>s<2?Ee(ie,Ie):(w.setByIndices=!0,w.indicesToOffset=!0,`set_${e}ByIndices(${ie}, ${Ie});`),get:We,getByOffset:it,getByIndices:at,usage:i,name:e,strides:T,shape:R,rank:s}},$=(e,t,r,i=1)=>A(e,t,r,"input",i),k=(e,t,r,i=1)=>A(e,t,r,"output",i),j=(e,t,r)=>A(e,t,r,"atomicOutput",1),te=(e,t,r,i=1)=>A(e,t,r,"internal",i),F=class{constructor(e,t){this.normalizedDispatchGroup=e,this.limits=t,this.internalVariables=[],this.variables=[],this.uniforms=[],this.variableIndex=0}guardAgainstOutOfBoundsWorkgroupSizes(e){return`if (global_idx >= ${typeof e=="number"?`${e}u`:e}) { return; }`}mainStart(e=Vr){let t=typeof e=="number"?e:e[0],r=typeof e=="number"?1:e[1],i=typeof e=="number"?1:e[2];if(t>this.limits.maxComputeWorkgroupSizeX||r>this.limits.maxComputeWorkgroupSizeY||i>this.limits.maxComputeWorkgroupSizeZ)throw new Error(`workgroup size [${t}, ${r}, ${i}] exceeds the maximum workgroup size [${this.limits.maxComputeWorkgroupSizeX}, ${this.limits.maxComputeWorkgroupSizeY}, ${this.limits.maxComputeWorkgroupSizeZ}].`);if(t*r*i>this.limits.maxComputeInvocationsPerWorkgroup)throw new Error(`workgroup size [${t}, ${r}, ${i}] exceeds the maximum workgroup invocations ${this.limits.maxComputeInvocationsPerWorkgroup}.`);let a=this.normalizedDispatchGroup[1]===1&&this.normalizedDispatchGroup[2]===1,n=a?`@builtin(global_invocation_id) global_id : vec3<u32>,
    @builtin(workgroup_id) workgroup_id : vec3<u32>,
    @builtin(local_invocation_index) local_idx : u32,
    @builtin(local_invocation_id) local_id : vec3<u32>`:`@builtin(global_invocation_id) global_id : vec3<u32>,
                                             @builtin(local_invocation_id) local_id : vec3<u32>,
    @builtin(local_invocation_index) local_idx : u32,
    @builtin(workgroup_id) workgroup_id : vec3<u32>,
    @builtin(num_workgroups) num_workgroups : vec3<u32>`,s=a?`let global_idx = global_id.x;
         let workgroup_index = workgroup_id.x;`:`let workgroup_index = workgroup_id.z * num_workgroups[0] * num_workgroups[1] +
             workgroup_id.y * num_workgroups[0] + workgroup_id.x;
         let global_idx = workgroup_index * ${t*r*i}u + local_idx;`;return`@compute @workgroup_size(${t}, ${r}, ${i})
  fn main(${n}) {
    ${s}
  `}appendVariableUniforms(e){e.rank!==0&&(e.shape.startsWith("uniforms.")&&this.uniforms.push({name:e.shape.replace("uniforms.",""),type:"u32",length:e.rank}),e.strides.startsWith("uniforms.")&&this.uniforms.push({name:e.strides.replace("uniforms.",""),type:"u32",length:e.rank}))}declareVariable(e,t){if(e.usage==="internal")throw new Error("cannot use internal variable with declareVariable(). use registerInternalVariables() instead.");this.variables.push(e),this.appendVariableUniforms(e);let r=e.usage==="input"?"read":"read_write",i=e.usage==="atomicOutput"?"atomic<i32>":e.type.storage;return`@group(0) @binding(${t}) var<storage, ${r}> ${e.name}: array<${i}>;`}declareVariables(...e){return e.map(t=>this.declareVariable(t,this.variableIndex++)).join(`
`)}registerInternalVariable(e){if(e.usage!=="internal")throw new Error("cannot use input or output variable with registerInternalVariable(). use declareVariables() instead.");this.internalVariables.push(e),this.appendVariableUniforms(e)}registerInternalVariables(...e){return e.forEach(t=>this.registerInternalVariable(t)),this}registerUniform(e,t,r=1){return this.uniforms.push({name:e,type:t,length:r}),this}registerUniforms(e){return this.uniforms=this.uniforms.concat(e),this}uniformDeclaration(){if(this.uniforms.length===0)return"";let e=[];for(let{name:t,type:r,length:i}of this.uniforms)if(i&&i>4)r==="f16"?e.push(`@align(16) ${t}:array<mat2x4<${r}>, ${Math.ceil(i/8)}>`):e.push(`${t}:array<vec4<${r}>, ${Math.ceil(i/4)}>`);else{let a=i==null||i===1?r:`vec${i}<${r}>`;e.push(`${t}:${a}`)}return`
      struct Uniforms { ${e.join(", ")} };
      @group(0) @binding(${this.variableIndex}) var<uniform> uniforms: Uniforms;`}get additionalImplementations(){return this.uniformDeclaration()+this.variables.map(e=>e.impl()).join(`
`)+this.internalVariables.map(e=>e.impl()).join(`
`)}get variablesInfo(){if(this.uniforms.length===0)return;let e=t=>[12,10,1,6][["u32","f16","f32","i32"].indexOf(t)];return this.uniforms.map(t=>[e(t.type),t.length??1])}},K=(e,t)=>new F(e,t)}),ne,de,pe,fe,ke,lt,Je,Pe,Be,st=x(()=>{"use strict";Ce(),Me(),xt(),X(),ne=(e,t)=>{if(!e||e.length!==1)throw new Error("Transpose requires 1 input.");if(t.length!==0&&t.length!==e[0].dims.length)throw new Error(`perm size ${t.length} does not match input rank ${e[0].dims.length}`)},de=(e,t)=>t.length!==0?t:[...new Array(e).keys()].reverse(),pe=(e,t)=>Z.sortBasedOnPerm(e,de(e.length,t)),fe=(e,t,r,i)=>{let a=`fn perm(i: ${i.type.indices}) -> ${r.type.indices} {
    var a: ${r.type.indices};`;for(let n=0;n<t;++n)a+=`a[${e[n]}]=i[${n}];`;return a+="return a;}"},ke=(e,t)=>{let r=[],i=[];for(let a=0;a<e.length;++a)e[a]!==1&&r.push(e[a]),e[t[a]]!==1&&i.push(t[a]);return{newShape:r,newPerm:i}},lt=(e,t)=>{let r=0;for(let i=0;i<e.length;++i)if(t[e[i]]!==1){if(e[i]<r)return!1;r=e[i]}return!0},Je=(e,t)=>{let r=e.dataType,i=e.dims.length,a=de(i,t),n=pe(e.dims,a),s=e.dims,o=n,u=i<2||lt(a,e.dims),l;if(u)return l=w=>{let I=$("input",r,s,4),R=k("output",r,o,4);return`
  ${w.registerUniform("output_size","u32").declareVariables(I,R)}
  ${w.mainStart()}
    ${w.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
    output[global_idx] = input[global_idx];
  }`},{name:"TransposeCopy",shaderCache:{inputDependencies:["type"]},getRunData:()=>{let w=Z.size(n);return{outputs:[{dims:n,dataType:e.dataType}],dispatchGroup:{x:Math.ceil(w/64/4)},programUniforms:[{type:12,data:Math.ceil(w/4)}]}},getShaderSource:l};let{newShape:c,newPerm:m}=ke(e.dims,a),g=Z.areEqual(m,[2,3,1]),b=Z.areEqual(m,[3,1,2]);if(c.length===2||g||b){s=g?[c[0],c[1]*c[2]]:b?[c[0]*c[1],c[2]]:c,o=[s[1],s[0]];let w=16;return l=I=>{let R=$("a",r,s.length),T=k("output",r,o.length);return`
  ${I.registerUniform("output_size","u32").declareVariables(R,T)}
  var<workgroup> tile : array<array<${T.type.value}, ${w+1}>, ${w}>;
  ${I.mainStart([w,w,1])}
    let stride = (uniforms.output_shape[1] - 1) / ${w} + 1;
    let workgroup_id_x = workgroup_index % stride;
    let workgroup_id_y = workgroup_index / stride;
    let input_col = workgroup_id_y * ${w}u + local_id.x;
    let input_row = workgroup_id_x * ${w}u + local_id.y;
    if (input_row < uniforms.a_shape[0] && input_col < uniforms.a_shape[1]) {
      tile[local_id.y][local_id.x] = ${R.getByIndices(`${R.type.indices}(input_row, input_col)`)};
    }
    workgroupBarrier();

    let output_col = workgroup_id_x * ${w}u + local_id.x;
    let output_row = workgroup_id_y * ${w}u + local_id.y;
    if (output_row < uniforms.output_shape[0] && output_col < uniforms.output_shape[1]) {
      ${T.setByIndices(`${T.type.indices}(output_row, output_col)`,"tile[local_id.x][local_id.y]")}
    }
  }`},{name:"TransposeShared",shaderCache:{inputDependencies:["type"]},getRunData:()=>{let I=Z.size(n);return{outputs:[{dims:n,dataType:e.dataType}],dispatchGroup:{x:Math.ceil(o[1]/w),y:Math.ceil(o[0]/w)},programUniforms:[{type:12,data:I},...$e(s,o)]}},getShaderSource:l}}return l=w=>{let I=$("a",r,s.length),R=k("output",r,o.length);return`
  ${w.registerUniform("output_size","u32").declareVariables(I,R)}

  ${fe(a,i,I,R)}

  ${w.mainStart()}
    ${w.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}

    let indices = ${R.offsetToIndices("global_idx")};
    let aIndices = perm(indices);

    ${R.setByOffset("global_idx",I.getByIndices("aIndices"))}
  }`},{name:"Transpose",shaderCache:{hint:`${t}`,inputDependencies:["rank"]},getRunData:()=>{let w=Z.size(n);return{outputs:[{dims:n,dataType:e.dataType}],dispatchGroup:{x:Math.ceil(w/64)},programUniforms:[{type:12,data:w},...$e(s,o)]}},getShaderSource:l}},Pe=(e,t)=>{ne(e.inputs,t.perm),e.compute(Je(e.inputs[0],t.perm))},Be=e=>He({perm:e.perm})}),Ft,yr,ht,rt,Ht,wr,Zt,Fi,ma,La,cr,Na,Fa,zt,qt,ga,p,_,B,C,L,G=x(()=>{"use strict";Ce(),Me(),X(),bs(),st(),Ft={max:"select(bestValue, candidate, candidate > bestValue)",min:"select(bestValue, candidate, candidate < bestValue)",mean:"bestValue + candidate",sum:"bestValue + candidate",prod:"bestValue * candidate",sumSquare:"bestValue + candidate * candidate",logSumExp:"bestValue + exp(candidate)",l1:"bestValue + abs(candidate)",l2:"bestValue + candidate * candidate",logSum:"bestValue + candidate"},yr={max:"select(bestValue, candidate, candidate > bestValue)",min:"select(bestValue, candidate, candidate < bestValue)",mean:"bestValue + candidate",sum:"bestValue + candidate",prod:"bestValue * candidate",sumSquare:"bestValue + candidate",logSumExp:"bestValue + candidate",l1:"bestValue + candidate",l2:"bestValue + candidate",logSum:"bestValue + candidate"},ht={max:"_A[offset]",min:"_A[offset]",mean:"0",sum:"0",prod:"1",sumSquare:"0",logSumExp:"0",l1:"0",l2:"0",logSum:"0"},rt={max:"bestValue",min:"bestValue",sum:"bestValue",prod:"bestValue",sumSquare:"bestValue",logSumExp:"log(bestValue)",l1:"bestValue",l2:"sqrt(bestValue)",logSum:"log(bestValue)"},Ht=(e,t)=>{let r=[];for(let i=t-e;i<t;++i)r.push(i);return r},wr=(e,t)=>{let r=[],i=e.length;for(let n=0;n<i;n++)t.indexOf(n)===-1&&r.push(e[n]);let a=t.map(n=>e[n]);return[r,a]},Zt=(e,t)=>{let r=e.length+t.length,i=[],a=0;for(let n=0;n<r;n++)t.indexOf(n)===-1?i.push(e[a++]):i.push(1);return i},Fi=(e,t)=>{for(let r=0;r<e.length;++r)if(e[e.length-r-1]!==t-1-r)return!1;return!0},ma=(e,t)=>{let r=[];if(!Fi(e,t)){for(let i=0;i<t;++i)e.indexOf(i)===-1&&r.push(i);e.forEach(i=>r.push(i))}return r},La=(e,t,r,i,a,n,s)=>{let o=r[0].dims,u=Z.size(n),l=Z.size(s),c=$("_A",r[0].dataType,o),m=k("output",a,n),g=64;u===1&&(g=256);let b=`
          var<workgroup> aBestValues : array<f32, ${g}>;
       `,w=I=>`
        ${I.registerUniform("reduceSize","u32").declareVariables(c,m)}
        ${b}
        fn DIV_CEIL(a : u32, b : u32) -> u32 {
          return ((a - 1u) / b + 1u);
         }
         ${I.mainStart(g)}

          let outputIndex = global_idx / ${g};
          let offset = outputIndex * uniforms.reduceSize;

          var bestValue = f32(${ht[i]});
          let Length = uniforms.reduceSize;
          for (var k = local_idx; k < Length; k = k + ${g}) {
           let candidate = f32(${c.getByOffset("offset + k")});
           bestValue = ${Ft[i]};
          }
          aBestValues[local_idx] = bestValue;
          workgroupBarrier();

         var reduceSize = min(Length, ${g}u);
         for (var currentSize = reduceSize / 2u; reduceSize > 1u;
             currentSize = reduceSize / 2u) {
           let interval = DIV_CEIL(reduceSize, 2u);
           if (local_idx < currentSize) {
            let candidate = aBestValues[local_idx + interval];
            bestValue = ${yr[i]};
            aBestValues[local_idx] = bestValue;
           }
           reduceSize = interval;
           workgroupBarrier();
         }

         if (local_idx == 0u) {
          ${m.setByOffset("outputIndex",`${i==="mean"?`${m.type.storage}(bestValue / f32(uniforms.reduceSize))`:`${m.type.storage}(${rt[i]})`}`)};
         }
        }`;return{name:e,shaderCache:{hint:`${t};${g}`,inputDependencies:["type"]},getShaderSource:w,getRunData:()=>({outputs:[{dims:n,dataType:a}],dispatchGroup:{x:u},programUniforms:[{type:12,data:l}]})}},cr=(e,t,r,i)=>{let a=e.inputs.length===1?r:Qe(e.inputs,r),n=a.axes;n.length===0&&!a.noopWithEmptyAxes&&(n=e.inputs[0].dims.map((b,w)=>w));let s=Z.normalizeAxes(n,e.inputs[0].dims.length),o=s,u=e.inputs[0],l=ma(o,e.inputs[0].dims.length);l.length>0&&(u=e.compute(Je(e.inputs[0],l),{inputs:[0],outputs:[-1]})[0],o=Ht(o.length,u.dims.length));let[c,m]=wr(u.dims,o),g=c;a.keepDims&&(g=Zt(c,s)),e.compute(La(t,a.cacheKey,[u],i,e.inputs[0].dataType,g,m),{inputs:[u]})},Na=(e,t)=>{cr(e,"ReduceMeanShared",t,"mean")},Fa=(e,t)=>{cr(e,"ReduceL1Shared",t,"l1")},zt=(e,t)=>{cr(e,"ReduceL2Shared",t,"l2")},qt=(e,t)=>{cr(e,"ReduceLogSumExpShared",t,"logSumExp")},ga=(e,t)=>{cr(e,"ReduceMaxShared",t,"max")},p=(e,t)=>{cr(e,"ReduceMinShared",t,"min")},_=(e,t)=>{cr(e,"ReduceProdShared",t,"prod")},B=(e,t)=>{cr(e,"ReduceSumShared",t,"sum")},C=(e,t)=>{cr(e,"ReduceSumSquareShared",t,"sumSquare")},L=(e,t)=>{cr(e,"ReduceLogSumShared",t,"logSum")}}),oe,Se,Ue,Qe,mt,Lt,Gt,tr,Nt,It,Sr,ya,Hn,Tu,Eu,Qr,Su,ku,Iu,Au,Cu,Ou,zu,Ru,Bu,Mu,bs=x(()=>{"use strict";Ce(),Me(),xt(),X(),G(),oe=e=>{if(!e||e.length===0||e.length>2)throw new Error("Reduce op requires 1 or 2 inputs.");if(e.length===2&&e[1].dims.length!==1)throw new Error("Invalid axes input dims.")},Se=e=>["","",`var value = ${e.getByIndices("input_indices")};`,""],Ue=(e,t,r,i,a,n,s=!1,o=!1)=>{let u=[],l=r[0].dims,c=l.length,m=Z.normalizeAxes(a,c),g=!o&&m.length===0;l.forEach((I,R)=>{g||m.indexOf(R)>=0?s&&u.push(1):u.push(I)});let b=u.length,w=Z.size(u);return{name:e,shaderCache:t,getShaderSource:I=>{let R=[],T=$("_A",r[0].dataType,c),v=k("output",n,b),M=i(T,v,m),D=M[2];for(let P=0,V=0;P<c;P++)g||m.indexOf(P)>=0?(s&&V++,D=`for(var j${P}: u32 = 0; j${P} < ${l[P]}; j${P}++) {
                  ${M[2].includes("last_index")?`let last_index = j${P};`:""}
                  ${T.indicesSet("input_indices",P,`j${P}`)}
                  ${D}
                }`):(R.push(`${T.indicesSet("input_indices",P,v.indicesGet("output_indices",V))};`),V++);return`

        ${I.registerUniform("output_size","u32").declareVariables(T,v)}

        ${I.mainStart()}
          ${I.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
          var input_indices: ${T.type.indices};
          let output_indices = ${v.offsetToIndices("global_idx")};

          ${R.join(`
`)}
          ${M[0]}       // init ops for reduce max/min
          ${M[1]}
          ${D}
          ${M[3]}
          ${M.length===4?v.setByOffset("global_idx","value"):M.slice(4).join(`
`)}
        }`},getRunData:()=>({outputs:[{dims:u,dataType:n}],dispatchGroup:{x:Math.ceil(w/64)},programUniforms:[{type:12,data:w},...$e(l,u)]})}},Qe=(e,t)=>{let r=[];return e[1].dims[0]>0&&e[1].getBigInt64Array().forEach(i=>r.push(Number(i))),He({axes:r,keepDims:t.keepDims,noopWithEmptyAxes:t.noopWithEmptyAxes})},mt=(e,t,r,i)=>{let a=e.inputs,n=a.length===1?r:Qe(a,r);e.compute(Ue(t,{hint:n.cacheKey,inputDependencies:["rank"]},[a[0]],n.noopWithEmptyAxes&&n.axes.length===0?Se:i,n.axes,a[0].dataType,n.keepDims,n.noopWithEmptyAxes),{inputs:[0]})},Lt=(e,t)=>{oe(e.inputs),mt(e,"ReduceLogSum",t,(r,i)=>[`var value = ${i.type.storage}(0);`,"",`value += ${r.getByIndices("input_indices")};`,"value = log(value);"])},Gt=(e,t)=>{oe(e.inputs),mt(e,"ReduceL1",t,(r,i)=>[`var value = ${i.type.storage}(0);`,"",`value += abs(${r.getByIndices("input_indices")});`,""])},tr=(e,t)=>{oe(e.inputs),mt(e,"ReduceL2",t,(r,i)=>[`var t = ${i.type.value}(0); var value = ${i.type.value}(0);`,"",`t = ${r.getByIndices("input_indices")}; value += (t * t);`,"value = sqrt(value);"])},Nt=(e,t)=>{oe(e.inputs),mt(e,"ReduceLogSumExp",t,(r,i)=>[`var value = ${i.type.storage}(0);`,"",`value += exp(${r.getByIndices("input_indices")});`,"value = log(value);"])},It=(e,t)=>{oe(e.inputs),mt(e,"ReduceMax",t,(r,i,a)=>{let n=[];for(let s=0;s<r.rank;s++)(a.indexOf(s)>=0||a.length===0)&&n.push(r.indicesSet("input_indices",s,0));return[`${n.join(`
`)}`,`var value = ${r.getByIndices("input_indices")};`,`value = max(value, ${r.getByIndices("input_indices")});`,""]})},Sr=(e,t)=>{oe(e.inputs),mt(e,"ReduceMean",t,(r,i,a)=>{let n=1;for(let s=0;s<r.rank;s++)(a.indexOf(s)>=0||a.length===0)&&(n*=e.inputs[0].dims[s]);return["var sum = f32(0);","",`sum += f32(${r.getByIndices("input_indices")});`,`let value = ${i.type.value}(sum / ${n});`]})},ya=(e,t)=>{oe(e.inputs),mt(e,"ReduceMin",t,(r,i,a)=>{let n=[];for(let s=0;s<r.rank;s++)(a.indexOf(s)>=0||a.length===0)&&n.push(`input_indices[${s}] = 0;`);return[`${n.join(`
`)}`,`var value = ${r.getByIndices("input_indices")};`,`value = min(value, ${r.getByIndices("input_indices")});`,""]})},Hn=(e,t)=>{oe(e.inputs),mt(e,"ReduceProd",t,(r,i)=>[`var value = ${i.type.storage}(1);`,"",`value *= ${r.getByIndices("input_indices")};`,""])},Tu=(e,t)=>{oe(e.inputs),mt(e,"ReduceSum",t,(r,i)=>[`var value = ${i.type.storage}(0);`,"",`value += ${r.getByIndices("input_indices")};`,""])},Eu=(e,t)=>{oe(e.inputs),mt(e,"ReduceSumSquare",t,(r,i)=>[`var t = ${i.type.value}(0); var value = ${i.type.value}(0);`,"",`t = ${r.getByIndices("input_indices")}; value += t * t;`,""])},Qr=(e,t,r)=>{if(t.length===0)return r;let i=1,a=1;for(let n=0;n<t.length;n++)t.indexOf(n)===-1?i*=e[n]:a*=e[n];return a<32&&i>1024},Su=(e,t)=>{Qr(e.inputs[0].dims,t.axes,t.noopWithEmptyAxes)?Sr(e,t):Na(e,t)},ku=(e,t)=>{Qr(e.inputs[0].dims,t.axes,t.noopWithEmptyAxes)?Gt(e,t):Fa(e,t)},Iu=(e,t)=>{Qr(e.inputs[0].dims,t.axes,t.noopWithEmptyAxes)?tr(e,t):zt(e,t)},Au=(e,t)=>{Qr(e.inputs[0].dims,t.axes,t.noopWithEmptyAxes)?Nt(e,t):qt(e,t)},Cu=(e,t)=>{Qr(e.inputs[0].dims,t.axes,t.noopWithEmptyAxes)?It(e,t):ga(e,t)},Ou=(e,t)=>{Qr(e.inputs[0].dims,t.axes,t.noopWithEmptyAxes)?ya(e,t):p(e,t)},zu=(e,t)=>{Qr(e.inputs[0].dims,t.axes,t.noopWithEmptyAxes)?Hn(e,t):_(e,t)},Ru=(e,t)=>{Qr(e.inputs[0].dims,t.axes,t.noopWithEmptyAxes)?Tu(e,t):B(e,t)},Bu=(e,t)=>{Qr(e.inputs[0].dims,t.axes,t.noopWithEmptyAxes)?Eu(e,t):C(e,t)},Mu=(e,t)=>{Qr(e.inputs[0].dims,t.axes,t.noopWithEmptyAxes)?Lt(e,t):L(e,t)}}),_s,Du,Pu,vs,jm=x(()=>{"use strict";Ce(),xt(),bs(),_s=e=>{if(!e||e.length===0||e.length>2)throw new Error("ArgMinMaxOp op requires 1 or 2 inputs.");if(e[0].dataType!==1)throw new Error("Invalid input type.")},Du=(e,t)=>{_s(e.inputs);let r=(i,a,n)=>{let s=[];for(let o=0;o<i.rank;o++)(n.indexOf(o)>=0||n.length===0)&&s.push(`input_indices[${o}] = 0;`);return[`${s.join(`
`)}`,`var value = ${i.getByIndices("input_indices")};
var best_index : i32 = 0;`,`if (${i.getByIndices("input_indices")} ${t.selectLastIndex>0?"<=":"<"} value) {
         value = ${i.getByIndices("input_indices")};
         best_index = i32(last_index);
       }`,"",a.setByOffset("global_idx","best_index")]};e.compute(Ue("ArgMin",{hint:t.cacheKey,inputDependencies:["rank"]},[e.inputs[0]],r,[t.axis],7,t.keepDims),{inputs:[0]})},Pu=(e,t)=>{_s(e.inputs);let r=(i,a,n)=>{let s=[];for(let o=0;o<i.rank;o++)(n.indexOf(o)>=0||n.length===0)&&s.push(`input_indices[${o}] = 0;`);return[`${s.join(`
`)}`,`var value = ${i.getByIndices("input_indices")};
var best_index : i32 = 0;`,`if (${i.getByIndices("input_indices")} ${t.selectLastIndex>0?">=":">"} value) {
         value = ${i.getByIndices("input_indices")};
         best_index = i32(last_index);
       }`,"",a.setByOffset("global_idx","best_index")]};e.compute(Ue("argMax",{hint:t.cacheKey,inputDependencies:["rank"]},[e.inputs[0]],r,[t.axis],7,t.keepDims),{inputs:[0]})},vs=e=>He(e)}),Uu,Kn,Lu,Nu,Fu,_n,Vu,qu,$s=x(()=>{"use strict";Ce(),Me(),Li(),X(),Uu=(e,t)=>{let r=e[0],i=e[1],a=e[2],n=e[3],s=e[4],o=e[5];if(s&&o)throw new Error("Attention cannot have both past and attention_bias");if(r.dims.length!==3)throw new Error('Input "input" must have 3 dimensions');let u=r.dims[0],l=r.dims[1],c=r.dims[2];if(a.dims.length!==1)throw new Error('Input "bias" is expected to have 1 dimensions');if(i.dims.length!==2)throw new Error('Input "weights" is expected to have 2 dimensions');if(i.dims[0]!==c)throw new Error("Input 1 dimension 0 should have same length as dimension 2 of input 0");if(a.dims[0]!==i.dims[1])throw new Error('Input "bias" dimension 0 should have same length as dimension 1 of input "weights"');let m=a.dims[0]/3,g=m,b=g;if(t.qkvHiddenSizes.length>0){if(t.qkvHiddenSizes.length!==3)throw new Error("qkv_hidden_sizes attribute should have 3 elements");for(let M of t.qkvHiddenSizes)if(M%t.numHeads!==0)throw new Error("qkv_hidden_sizes should be divisible by num_heads");m=t.qkvHiddenSizes[0],g=t.qkvHiddenSizes[1],b=t.qkvHiddenSizes[2]}let w=l;if(m!==g)throw new Error("qkv_hidden_sizes first element should be same as the second");if(a.dims[0]!==m+g+b)throw new Error('Input "bias" dimension 0 should have same length as sum of Q/K/V hidden sizes');let I=0;if(s){if(g!==b)throw new Error('Input "past" expect k_hidden_size == v_hidden_size');if(s.dims.length!==5)throw new Error('Input "past" must have 5 dimensions');if(s.dims[0]!==2)throw new Error('Input "past" first dimension must be 2');if(s.dims[1]!==u)throw new Error('Input "past" second dimension must be batch_size');if(s.dims[2]!==t.numHeads)throw new Error('Input "past" third dimension must be num_heads');if(s.dims[4]!==g/t.numHeads)throw new Error('Input "past" fifth dimension must be k_hidden_size / num_heads');t.pastPresentShareBuffer||(I=s.dims[3])}let R=w+I,T=-1,v=0;if(n)throw new Error("Mask not supported");if(s)throw new Error("past is not supported");if(o){if(o.dims.length!==4)throw new Error('Input "attention_bias" must have 4 dimensions');if(o.dims[0]!==u||o.dims[1]!==t.numHeads||o.dims[2]!==l||o.dims[3]!==R)throw new Error('Expect "attention_bias" shape (batch_size, num_heads, sequence_length, total_sequence_length)')}return{batchSize:u,sequenceLength:l,pastSequenceLength:I,kvSequenceLength:w,totalSequenceLength:R,maxSequenceLength:T,inputHiddenSize:c,hiddenSize:m,vHiddenSize:b,headSize:Math.floor(m/t.numHeads),vHeadSize:Math.floor(b/t.numHeads),numHeads:t.numHeads,isUnidirectional:!1,pastPresentShareBuffer:!1,maskFilterValue:t.maskFilterValue,maskType:v,scale:t.scale,broadcastResPosBias:!1,passPastInKv:!1,qkvFormat:1}},Kn=(e,t,r)=>t&&e?`
      let total_sequence_length_input = u32(${t.getByOffset("0")});
      let present_sequence_length = max(total_sequence_length_input, uniforms.past_sequence_length);
      let is_subsequent_prompt: bool = sequence_length > 1 && sequence_length != total_sequence_length_input;
      let is_first_prompt: bool = is_subsequent_prompt == false && sequence_length == total_sequence_length_input;
      total_sequence_length = u32(${e==null?void 0:e.getByOffset("batchIdx")}) + 1;
      var past_sequence_length: u32 = 0;
      if (is_first_prompt == false) {
        past_sequence_length = total_sequence_length - sequence_length;
      }
       `:`
    ${r?"let past_sequence_length = uniforms.past_sequence_length":""};
    let present_sequence_length = total_sequence_length;
    `,Lu=(e,t,r,i,a,n,s,o)=>{let u=_t(s?1:n),l=64,c=n/u;c<l&&(l=32);let m=Math.ceil(n/u/l),g=[{type:12,data:t},{type:12,data:r},{type:12,data:i},{type:12,data:a},{type:12,data:c},{type:12,data:m}],b=Ot(e.dataType,u),w=Mt(1,u),I=["type"];s&&I.push("type"),o&&I.push("type");let R=T=>{let v=k("x",e.dataType,e.dims,u),M=[v],D=s?$("seq_lens",s.dataType,s.dims):void 0;D&&M.push(D);let P=o?$("total_sequence_length_input",o.dataType,o.dims):void 0;P&&M.push(P);let V=Mt(e.dataType),H=[{name:"batch_size",type:"u32"},{name:"num_heads",type:"u32"},{name:"past_sequence_length",type:"u32"},{name:"sequence_length",type:"u32"},{name:"total_sequence_length",type:"u32"},{name:"elements_per_thread",type:"u32"}];return`
  var<workgroup> thread_max: array<f32, ${l}>;
  var<workgroup> thread_sum: array<f32, ${l}>;
  ${T.registerUniforms(H).declareVariables(...M)}
  ${T.mainStart([l,1,1])}
    let batchIdx = workgroup_id.z / uniforms.num_heads;
    let headIdx = workgroup_id.z % uniforms.num_heads;
    let sequence_length = uniforms.sequence_length;
    var total_sequence_length = uniforms.total_sequence_length;
    ${Kn(D,P,!1)}
    let local_offset = local_idx * uniforms.elements_per_thread;
    let offset = (global_idx / ${l}) * uniforms.total_sequence_length + local_offset;
    let seq_causal_length = ${s?"u32(past_sequence_length + workgroup_id.y + 1)":"total_sequence_length"};
    var thread_max_vector = ${w}(-3.4028234663852886e+38f);
    for (var i: u32 = 0; i < uniforms.elements_per_thread && i + local_offset < seq_causal_length; i++) {
      thread_max_vector = max(${w}(x[offset + i]), thread_max_vector);
    }
    thread_max[local_idx] = ${(()=>{switch(u){case 1:return"thread_max_vector";case 2:return"max(thread_max_vector.x, thread_max_vector.y)";case 4:return"max(max(thread_max_vector.x, thread_max_vector.y), max(thread_max_vector.z, thread_max_vector.w))";default:throw new Error(`Unsupported components: ${u}`)}})()};
    workgroupBarrier();

    var max_value =  f32(-3.4028234663852886e+38f);
    for (var i = 0u; i < ${l}; i++) {
      max_value = max(thread_max[i], max_value);
    }

    var sum_vector = ${w}(0);
    for (var i: u32 = 0; i < uniforms.elements_per_thread && i + local_offset < seq_causal_length; i++) {
      sum_vector += exp(${w}(x[offset + i]) - max_value);
    }
    thread_sum[local_idx] = ${(()=>{switch(u){case 1:return"sum_vector";case 2:return"sum_vector.x + sum_vector.y";case 4:return"sum_vector.x + sum_vector.y + sum_vector.z + sum_vector.w";default:throw new Error(`Unsupported components: ${u}`)}})()};
    workgroupBarrier();

    var sum: f32 = 0;
    for (var i = 0u; i < ${l}; i++) {
      sum += thread_sum[i];
    }

    if (sum == 0) {
      for (var i: u32 = 0; i < uniforms.elements_per_thread && i + local_offset < seq_causal_length; i++) {
        x[offset + i] = ${v.type.value}(${V}(1.0) / ${V}(seq_causal_length));
      }
    } else {
      for (var i: u32 = 0; i < uniforms.elements_per_thread && i + local_offset < seq_causal_length; i++) {
        var f32input = ${w}(x[offset + i]);
        x[offset + i] = ${v.type.value}(exp(f32input - max_value) / sum);
      }
    }
      ${s?`
        for (var total_seq_id: u32 = seq_causal_length; total_seq_id + local_offset < uniforms.total_sequence_length; total_seq_id++) {
          x[offset + total_seq_id] = ${v.type.value}(${V}(0));
        }`:""};
  }`};return{name:"AttentionProbsSoftmax",shaderCache:{hint:`${l};${b};${u}`,inputDependencies:I},getShaderSource:R,getRunData:()=>({outputs:[],dispatchGroup:{x:1,y:a,z:t*r},programUniforms:g})}},Nu=(e,t,r,i,a,n,s,o,u)=>{let l=s+n.kvSequenceLength,c=[n.batchSize,n.numHeads,n.sequenceLength,l],m=e>1&&i,g=n.kvNumHeads?n.kvNumHeads:n.numHeads,b=m?[n.batchSize,g,l,n.headSize]:void 0,w=n.nReps?n.nReps:1,I=n.scale===0?1/Math.sqrt(n.headSize):n.scale,R=_t(n.headSize),T=n.headSize/R,v=12,M={x:Math.ceil(l/v),y:Math.ceil(n.sequenceLength/v),z:n.batchSize*n.numHeads},D=[{type:12,data:n.sequenceLength},{type:12,data:T},{type:12,data:l},{type:12,data:n.numHeads},{type:12,data:n.headSize},{type:1,data:I},{type:12,data:s},{type:12,data:n.kvSequenceLength},{type:12,data:w}],P=m&&i&&Z.size(i.dims)>0,V=["type","type"];P&&V.push("type"),a&&V.push("type"),o&&V.push("type"),u&&V.push("type");let H=[{dims:c,dataType:t.dataType,gpuDataType:0}];m&&H.push({dims:b,dataType:t.dataType,gpuDataType:0});let J=se=>{let me=$("q",t.dataType,t.dims,R),Oe=$("key",r.dataType,r.dims,R),ve=[me,Oe];if(P){let De=$("past_key",i.dataType,i.dims,R);ve.push(De)}a&&ve.push($("attention_bias",a.dataType,a.dims));let Ee=o?$("seq_lens",o.dataType,o.dims):void 0;Ee&&ve.push(Ee);let it=u?$("total_sequence_length_input",u.dataType,u.dims):void 0;it&&ve.push(it);let ot=k("output",t.dataType,c),Le=[ot];m&&Le.push(k("present_key",t.dataType,b,R));let We=Mt(1,R),at=[{name:"M",type:"u32"},{name:"K",type:"u32"},{name:"N",type:"u32"},{name:"num_heads",type:"u32"},{name:"head_size",type:"u32"},{name:"alpha",type:"f32"},{name:"past_sequence_length",type:"u32"},{name:"kv_sequence_length",type:"u32"},{name:"n_reps",type:"u32"}];return`
  const TILE_SIZE = ${v}u;

  var<workgroup> tileQ: array<${me.type.storage}, ${v*v}>;
  var<workgroup> tileK: array<${me.type.storage}, ${v*v}>;
  ${se.registerUniforms(at).declareVariables(...ve,...Le)}
  ${se.mainStart([v,v,1])}
    // x holds the N and y holds the M
    let headIdx = workgroup_id.z % uniforms.num_heads;
    let kvHeadIdx = ${w===1?"headIdx":"headIdx / uniforms.n_reps"};
    let kv_num_heads = ${w===1?"uniforms.num_heads":"uniforms.num_heads / uniforms.n_reps"};
    let batchIdx = workgroup_id.z / uniforms.num_heads;
    let m = workgroup_id.y * TILE_SIZE;
    let n = workgroup_id.x * TILE_SIZE;
    let sequence_length = uniforms.M;
    var total_sequence_length = uniforms.N;
    ${Kn(Ee,it,!0)}
    let absKvHeadIdx = batchIdx * kv_num_heads + kvHeadIdx;
    let qOffset = workgroup_id.z * uniforms.M * uniforms.K + m * uniforms.K;
    ${P&&m?"let pastKeyOffset = absKvHeadIdx * uniforms.past_sequence_length * uniforms.K;":""};
    let kOffset = absKvHeadIdx * uniforms.kv_sequence_length * uniforms.K;
    ${m?"let presentKeyOffset = absKvHeadIdx * uniforms.N * uniforms.K;":""}
    var value = ${We}(0);
    for (var w: u32 = 0u; w < uniforms.K; w += TILE_SIZE) {
      if (global_id.y < uniforms.M && w + local_id.x < uniforms.K) {
        tileQ[TILE_SIZE * local_id.y + local_id.x] = q[qOffset + local_id.y * uniforms.K + w + local_id.x];
      }
      if (n + local_id.y < uniforms.N && w + local_id.x < uniforms.K) {
        var idx = TILE_SIZE * local_id.y + local_id.x;
      ${P&&m?`
              if (n + local_id.y < past_sequence_length) {
                tileK[idx] = past_key[pastKeyOffset + (n + local_id.y) * uniforms.K + w + local_id.x];
              } else if (n + local_id.y - past_sequence_length < uniforms.kv_sequence_length) {
                tileK[idx] = key[kOffset + (n + local_id.y - past_sequence_length) * uniforms.K + w + local_id.x];
              }`:`
          if (n + local_id.y < uniforms.kv_sequence_length) {
            tileK[idx] = key[kOffset + (n + local_id.y) * uniforms.K + w + local_id.x];
          }`}
      ${m?`if (n + local_id.y < present_sequence_length) {
        present_key[presentKeyOffset + (n + local_id.y) * uniforms.K + w + local_id.x] = tileK[idx];
      }`:""}
      }
      workgroupBarrier();

      for (var k: u32 = 0u; k < TILE_SIZE && w+k < uniforms.K; k++) {
          value += ${We}(tileQ[TILE_SIZE * local_id.y + k] * tileK[TILE_SIZE * local_id.x + k]);
      }

      workgroupBarrier();
    }

    if (global_id.y < uniforms.M && global_id.x < total_sequence_length) {
      let headOffset = workgroup_id.z * uniforms.M * uniforms.N;
      let outputIdx = headOffset + global_id.y * uniforms.N + global_id.x;
      var sum: f32 = ${(()=>{switch(R){case 1:return"value";case 2:return"value.x + value.y";case 4:return"value.x + value.y + value.z + value.w";default:throw new Error(`Unsupported components: ${R}`)}})()};
        output[outputIdx] = ${ot.type.value} (sum * uniforms.alpha) + ${a?"attention_bias[outputIdx]":"0.0"};
    }
  }`};return{name:"AttentionProbs",shaderCache:{hint:`${R};${a!==void 0};${i!==void 0};${e}`,inputDependencies:V},getRunData:()=>({outputs:H,dispatchGroup:M,programUniforms:D}),getShaderSource:J}},Fu=(e,t,r,i,a,n,s=void 0,o=void 0)=>{let u=n+a.kvSequenceLength,l=a.nReps?a.nReps:1,c=a.vHiddenSize*l,m=e>1&&i,g=a.kvNumHeads?a.kvNumHeads:a.numHeads,b=m?[a.batchSize,g,u,a.headSize]:void 0,w=[a.batchSize,a.sequenceLength,c],I=12,R={x:Math.ceil(a.vHeadSize/I),y:Math.ceil(a.sequenceLength/I),z:a.batchSize*a.numHeads},T=[{type:12,data:a.sequenceLength},{type:12,data:u},{type:12,data:a.vHeadSize},{type:12,data:a.numHeads},{type:12,data:a.headSize},{type:12,data:c},{type:12,data:n},{type:12,data:a.kvSequenceLength},{type:12,data:l}],v=m&&i&&Z.size(i.dims)>0,M=["type","type"];v&&M.push("type"),s&&M.push("type"),o&&M.push("type");let D=[{dims:w,dataType:t.dataType,gpuDataType:0}];m&&D.push({dims:b,dataType:t.dataType,gpuDataType:0});let P=V=>{let H=$("probs",t.dataType,t.dims),J=$("v",r.dataType,r.dims),se=[H,J];v&&se.push($("past_value",i.dataType,i.dims));let me=s?$("seq_lens",s.dataType,s.dims):void 0;s&&se.push(me);let Oe=o?$("total_sequence_length_input",o.dataType,o.dims):void 0;o&&se.push(Oe);let ve=[k("output",t.dataType,w)];m&&ve.push(k("present_value",t.dataType,b));let Ee=[{name:"M",type:"u32"},{name:"K",type:"u32"},{name:"N",type:"u32"},{name:"num_heads",type:"u32"},{name:"head_size",type:"u32"},{name:"v_hidden_size",type:"u32"},{name:"past_sequence_length",type:"u32"},{name:"kv_sequence_length",type:"u32"},{name:"n_reps",type:"u32"}];return`
  const TILE_SIZE = ${I}u;
  var<workgroup> tileQ: array<${H.type.value}, ${I*I}>;
  var<workgroup> tileV: array<${H.type.value}, ${I*I}>;
  ${V.registerUniforms(Ee).declareVariables(...se,...ve)}
  ${V.mainStart([I,I,1])}
   let headIdx = workgroup_id.z % uniforms.num_heads;
   let batchIdx = workgroup_id.z / uniforms.num_heads;
   let kvHeadIdx = ${l===1?"headIdx":"headIdx / uniforms.n_reps"};
   let kv_num_heads = ${l===1?"uniforms.num_heads":"uniforms.num_heads / uniforms.n_reps"};
   let m = global_id.y;
   let n = global_id.x;
   let sequence_length = uniforms.M;
   var total_sequence_length = uniforms.K;
   ${Kn(me,Oe,!0)}
   let offsetA = workgroup_id.z * uniforms.M * uniforms.K + m * uniforms.K;
   let absKvHeadIdx = batchIdx * kv_num_heads + kvHeadIdx; // kvHeadIdx is relative to the batch
   ${v&&m?"let pastValueOffset = absKvHeadIdx * uniforms.N * uniforms.past_sequence_length + n;":""};
   let vOffset = absKvHeadIdx * uniforms.N * uniforms.kv_sequence_length + n;
   ${m?"let presentValueOffset = absKvHeadIdx * uniforms.N * uniforms.K + n;":""}
   var value = ${H.type.storage}(0);
   for (var w: u32 = 0u; w < uniforms.K; w += TILE_SIZE) {
      if (m < uniforms.M && w + local_id.x < uniforms.K) {
        tileQ[TILE_SIZE * local_id.y + local_id.x] = probs[offsetA + w + local_id.x];
      }
      if (n < uniforms.N && w + local_id.y < uniforms.K) {
        var idx = TILE_SIZE * local_id.y + local_id.x;
        ${v&&m?`
        if (w + local_id.y < past_sequence_length) {
          tileV[idx] = past_value[pastValueOffset + (w + local_id.y) * uniforms.N];
        } else if (w + local_id.y - past_sequence_length < uniforms.kv_sequence_length) {
          tileV[idx] = v[vOffset + (w + local_id.y - past_sequence_length) * uniforms.N];
        }
      `:`
            if (w + local_id.y < uniforms.kv_sequence_length) {
              tileV[idx] = v[vOffset + (w + local_id.y) * uniforms.N];
            }`}
        ${m?`
            if (w + local_id.y < present_sequence_length) {
          present_value[presentValueOffset + (w + local_id.y) * uniforms.N] = tileV[idx];
        }`:""}
      }
     workgroupBarrier();
     for (var k: u32 = 0u; k < TILE_SIZE && w+k < total_sequence_length; k++) {
       value += tileQ[TILE_SIZE * local_id.y + k] * tileV[TILE_SIZE * k + local_id.x];
     }
     workgroupBarrier();
   }

   // we need to transpose output from BNSH_v to BSND_v
   if (m < uniforms.M && n < uniforms.N) {
     let outputIdx = batchIdx * uniforms.M * uniforms.v_hidden_size + m * uniforms.v_hidden_size
       + headIdx * uniforms.N + n;
     output[outputIdx] = value;
   }
  }`};return{name:"AttentionScore",shaderCache:{hint:`${i!==void 0};${e}`,inputDependencies:M},getRunData:()=>({outputs:D,dispatchGroup:R,programUniforms:T}),getShaderSource:P}},_n=(e,t,r,i,a,n,s,o,u,l,c=void 0,m=void 0)=>{let g=Math.min(e.outputCount,1+(s?1:0)+(o?1:0)),b=g>1?s:void 0,w=g>1?o:void 0,I=g>1?l.pastSequenceLength:0,R=I+l.kvSequenceLength,T=u&&Z.size(u.dims)>0?u:void 0,v=[t,r];b&&Z.size(b.dims)>0&&v.push(b),T&&v.push(T),c&&v.push(c),m&&v.push(m);let M=e.compute(Nu(g,t,r,b,T,l,I,c,m),{inputs:v,outputs:g>1?[-1,1]:[-1]})[0];e.compute(Lu(M,l.batchSize,l.numHeads,I,l.sequenceLength,R,c,m),{inputs:c&&m?[M,c,m]:[M],outputs:[]});let D=[M,i];w&&Z.size(w.dims)>0&&D.push(w),c&&D.push(c),m&&D.push(m),e.compute(Fu(g,M,i,w,l,I,c,m),{inputs:D,outputs:g>1?[0,2]:[0]})},Vu=(e,t)=>{let r=[t.batchSize,t.numHeads,t.sequenceLength,t.headSize],i=t.sequenceLength,a=t.inputHiddenSize,n=t.headSize,s=12,o={x:Math.ceil(t.headSize/s),y:Math.ceil(t.sequenceLength/s),z:t.batchSize*t.numHeads},u=[e.inputs[0],e.inputs[1],e.inputs[2]],l=[{type:12,data:i},{type:12,data:a},{type:12,data:n},{type:12,data:t.numHeads},{type:12,data:t.headSize},{type:12,data:t.hiddenSize},{type:12,data:t.hiddenSize+t.hiddenSize+t.vHiddenSize}],c=m=>{let g=k("output_q",u[0].dataType,r),b=k("output_k",u[0].dataType,r),w=k("output_v",u[0].dataType,r),I=$("input",u[0].dataType,u[0].dims),R=$("weight",u[1].dataType,u[1].dims),T=$("bias",u[2].dataType,u[2].dims),v=I.type.storage,M=[{name:"M",type:"u32"},{name:"K",type:"u32"},{name:"N",type:"u32"},{name:"num_heads",type:"u32"},{name:"head_size",type:"u32"},{name:"hidden_size",type:"u32"},{name:"ldb",type:"u32"}];return`
  const TILE_SIZE = ${s}u;
  var<workgroup> tileInput: array<${v}, ${s*s}>;
  var<workgroup> tileWeightQ: array<${v}, ${s*s}>;
  var<workgroup> tileWeightK: array<${v}, ${s*s}>;
  var<workgroup> tileWeightV: array<${v}, ${s*s}>;
  ${m.registerUniforms(M).declareVariables(I,R,T,g,b,w)}
  ${m.mainStart([s,s,1])}
    let batchIndex = workgroup_id.z / uniforms.num_heads;
    let headNumber = workgroup_id.z % uniforms.num_heads;
    let m = global_id.y;
    let n = global_id.x;

    let inputOffset = batchIndex * (uniforms.M * uniforms.K) + m * uniforms.K;
    let biasOffsetQ = headNumber * uniforms.head_size;
    let biasOffsetK = uniforms.hidden_size + biasOffsetQ;
    let biasOffsetV = uniforms.hidden_size + biasOffsetK;

    var valueQ = ${v}(0);
    var valueK = ${v}(0);
    var valueV = ${v}(0);
    for (var w: u32 = 0u; w < uniforms.K; w += TILE_SIZE) {
      if (m < uniforms.M && w + local_id.x < uniforms.K) {
        tileInput[TILE_SIZE * local_id.y + local_id.x] = input[inputOffset + w + local_id.x];
      }
      if (n < uniforms.N && w + local_id.y < uniforms.K) {
        let offset = n + (w + local_id.y) * uniforms.ldb;
        tileWeightQ[TILE_SIZE * local_id.y + local_id.x] = weight[biasOffsetQ + offset];
        tileWeightK[TILE_SIZE * local_id.y + local_id.x] = weight[biasOffsetK + offset];
        tileWeightV[TILE_SIZE * local_id.y + local_id.x] = weight[biasOffsetV + offset];
      }
      workgroupBarrier();
      for (var k: u32 = 0u; k<TILE_SIZE && w+k < uniforms.K; k++) {
        let inputTileOffset = TILE_SIZE * local_id.y + k;
        let weightTileOffset = TILE_SIZE * k + local_id.x;
        valueQ += tileInput[inputTileOffset] * tileWeightQ[weightTileOffset];
        valueK += tileInput[inputTileOffset] * tileWeightK[weightTileOffset];
        valueV += tileInput[inputTileOffset] * tileWeightV[weightTileOffset];
      }

      workgroupBarrier();
    }

    let headOffset = (m * uniforms.N + n) % uniforms.head_size;
    valueQ += bias[headOffset + biasOffsetQ];
    valueK += bias[headOffset + biasOffsetK];
    valueV += bias[headOffset + biasOffsetV];

    let offset = workgroup_id.z * uniforms.M * uniforms.N;
    if (m < uniforms.M && n < uniforms.N) {
      let outputIdx = offset + m * uniforms.N + n;
      output_q[outputIdx] = valueQ;
      output_k[outputIdx] = valueK;
      output_v[outputIdx] = valueV;
    }
  }`};return e.compute({name:"AttentionPrepare",shaderCache:{inputDependencies:["type","type","type"]},getRunData:()=>({outputs:[{dims:r,dataType:e.inputs[0].dataType,gpuDataType:0},{dims:r,dataType:e.inputs[0].dataType,gpuDataType:0},{dims:r,dataType:e.inputs[0].dataType,gpuDataType:0}],dispatchGroup:o,programUniforms:l}),getShaderSource:c},{inputs:u,outputs:[-1,-1,-1]})},qu=(e,t)=>{let r=Uu(e.inputs,t),[i,a,n]=Vu(e,r);return _n(e,i,a,n,e.inputs[4],void 0,void 0,void 0,e.inputs[5],r)}}),Gu,Wu,ju,Hu,Hm=x(()=>{"use strict";kt(),Ce(),Me(),xt(),X(),Gu=(e,t)=>{if(!e||e.length!==5)throw new Error("BatchNormalization requires 5 inputs");let r=(i,a,n)=>{let s=a.length;if(s!==i.length)throw new Error(`${n}: num dimensions != ${s}`);a.forEach((o,u)=>{if(o!==i[u])throw new Error(`${n}: dim[${u}] do not match`)})};if(e[0].dims.length>1){let i=t.format==="NHWC"?t.spatial?e[0].dims.slice(-1):e[0].dims.slice(-1).concat(e[0].dims.slice(1,e[0].dims.length-1)):e[0].dims.slice(1,t.spatial?2:void 0);r(e[1].dims,i,"Invalid input scale"),r(e[2].dims,i,"Invalid input B"),r(e[3].dims,i,"Invalid input mean"),r(e[4].dims,i,"Invalid input var")}else r(e[1].dims,[1],"Invalid input scale"),r(e[2].dims,[1],"Invalid input B"),r(e[3].dims,[1],"Invalid input mean"),r(e[4].dims,[1],"Invalid input var")},Wu=(e,t)=>{let{epsilon:r,spatial:i,format:a}=t,n=e[0].dims,s=i?_t(n[n.length-1]):1,o=a==="NHWC"&&n.length>1?s:1,u=Z.size(n)/s,l=i,c=l?n.length:n,m=$("x",e[0].dataType,e[0].dims,s),g=$("scale",e[1].dataType,e[1].dims,o),b=$("bias",e[2].dataType,e[2].dims,o),w=$("inputMean",e[3].dataType,e[3].dims,o),I=$("inputVar",e[4].dataType,e[4].dims,o),R=k("y",e[0].dataType,c,s),T=()=>{let M="";if(i)M=`let cOffset = ${n.length===1?"0u":a==="NHWC"?`outputIndices[${n.length-1}] / ${s}`:"outputIndices[1]"};`;else if(a==="NCHW")M=`
            ${R.indicesSet("outputIndices","0","0")}
            let cOffset = ${R.indicesToOffset("outputIndices")};`;else{M=`var cIndices = ${g.type.indices}(0);
                       cIndices[0] = outputIndices[${n.length-1}];`;for(let D=1;D<g.rank;D++)M+=`cIndices[${D}] = outputIndices[${D}];`;M+=`let cOffset = ${g.indicesToOffset("cIndices")};`}return M},v=M=>`
  const epsilon = ${r};
  ${M.registerUniform("outputSize","u32").declareVariables(m,g,b,w,I,R)}
  ${M.mainStart()}
  ${M.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}
    var outputIndices = ${R.offsetToIndices(`global_idx * ${s}`)};
    ${T()}
    let scale = ${g.getByOffset("cOffset")};
    let bias = ${b.getByOffset("cOffset")};
    let inputMean = ${w.getByOffset("cOffset")};
    let inputVar = ${I.getByOffset("cOffset")};
    let x = ${m.getByOffset("global_idx")};
    let value = (x - inputMean) * inverseSqrt(inputVar + epsilon) * scale + bias;
    ${R.setByOffset("global_idx","value")}
  }`;return{name:"BatchNormalization",shaderCache:{hint:`${t.epsilon}_${t.format}_${i}_${s}`,inputDependencies:l?["rank","type","type","type","type"]:void 0},getShaderSource:v,getRunData:()=>({outputs:[{dims:e[0].dims,dataType:e[0].dataType}],dispatchGroup:{x:Math.ceil(u/64)},programUniforms:l?[{type:12,data:u},...$e(n)]:[{type:12,data:u}]})}},ju=e=>He(e),Hu=(e,t)=>{let{inputs:r,outputCount:i}=e,a=ju({...t,outputCount:i});if(ge.webgpu.validateInputContent&&Gu(r,a),t.trainingMode)throw new Error("BatchNormalization trainingMode is not supported yet.");e.compute(Wu(r,a))}}),Ku,Zu,Xu,Km=x(()=>{"use strict";Me(),X(),Ku=e=>{if(e[0].dims.length!==3)throw new Error("input should have 3 dimensions");if(![320,640,1280].includes(e[0].dims[2]))throw new Error("number of channels should be 320, 640 or 1280");if(e[1].dims.length!==1)throw new Error("bias is expected to have 1 dimensions");if(e[0].dims[2]!==e[1].dims[0])throw new Error("last dimension of input and bias are not the same")},Zu=e=>{let t=e[0].dims,r=e[0].dims[2],i=Z.size(t)/4,a=e[0].dataType,n=$("input",a,t,4),s=$("bias",a,[r],4),o=$("residual",a,t,4),u=k("output",a,t,4);return{name:"BiasAdd",getRunData:()=>({outputs:[{dims:t,dataType:e[0].dataType}],dispatchGroup:{x:Math.ceil(i/64)}}),getShaderSource:l=>`
  const channels = ${r}u / 4;
  ${l.declareVariables(n,s,o,u)}

  ${l.mainStart()}
    ${l.guardAgainstOutOfBoundsWorkgroupSizes(i)}
    let value = ${n.getByOffset("global_idx")}
      + ${s.getByOffset("global_idx % channels")} + ${o.getByOffset("global_idx")};
    ${u.setByOffset("global_idx","value")}
  }`}},Xu=e=>{Ku(e.inputs),e.compute(Zu(e.inputs))}}),Qu,dt,Yu,Ju,el,tl,rl,il,al,nl,sl,ol,ul,ll,dl,pl,vn,cl,Zn,fl,hl,ml,gl,yl,wl,bl,_l,vl,$l,xl,Tl,El,Sl,kl,Il,Al,xs,Cl,Ts,Es,Ol,zl,Rl,Bl,Ml,Dl,Ss=x(()=>{"use strict";Ce(),Me(),xt(),X(),Qu=(e,t,r,i,a,n,s)=>{let o=Math.ceil(t/4),u="";typeof a=="string"?u=`${a}(a)`:u=a("a");let l=$("inputData",r,[o],4),c=k("outputData",i,[o],4),m=[{name:"vec_size",type:"u32"}];return s&&m.push(...s),`
      ${e.registerUniforms(m).declareVariables(l,c)}

  ${n??""}

  ${e.mainStart()}
    ${e.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.vec_size")}

    let a = ${l.getByOffset("global_idx")};
    ${c.setByOffset("global_idx",u)}
  }`},dt=(e,t,r,i,a,n=e.dataType,s,o)=>{let u=[{type:12,data:Math.ceil(Z.size(e.dims)/4)}];return s&&u.push(...s),{name:t,shaderCache:{hint:a,inputDependencies:["type"]},getShaderSource:l=>Qu(l,Z.size(e.dims),e.dataType,n,r,i,o),getRunData:l=>({outputs:[{dims:e.dims,dataType:n}],dispatchGroup:{x:Math.ceil(Z.size(l[0].dims)/64/4)},programUniforms:u})}},Yu=e=>{e.compute(dt(e.inputs[0],"Abs","abs"))},Ju=e=>{e.compute(dt(e.inputs[0],"Acos","acos"))},el=e=>{e.compute(dt(e.inputs[0],"Acosh","acosh"))},tl=e=>{e.compute(dt(e.inputs[0],"Asin","asin"))},rl=e=>{e.compute(dt(e.inputs[0],"Asinh","asinh"))},il=e=>{e.compute(dt(e.inputs[0],"Atan","atan"))},al=e=>{e.compute(dt(e.inputs[0],"Atanh","atanh"))},nl=e=>He(e),sl=(e,t)=>{let r;switch(t.to){case 10:r="vec4<f16>";break;case 1:r="vec4<f32>";break;case 12:r="vec4<u32>";break;case 6:r="vec4<i32>";break;case 9:r="vec4<bool>";break;default:throw new RangeError(`not supported type (specified in attribute 'to' from 'Cast' operator): ${t.to}`)}e.compute(dt(e.inputs[0],"Cast",r,void 0,t.cacheKey,t.to))},ol=e=>{let t,r,i=e.length>=2&&e[1].data!==0,a=e.length>=3&&e[2].data!==0;switch(e[0].dataType){case 1:t=i?e[1].getFloat32Array()[0]:-34028234663852886e22,r=a?e[2].getFloat32Array()[0]:34028234663852886e22;break;case 10:t=i?e[1].getUint16Array()[0]:64511,r=a?e[2].getUint16Array()[0]:31743;break;default:throw new Error("Unsupport data type")}return He({min:t,max:r})},ul=(e,t)=>{let r=t||ol(e.inputs),i=Mt(e.inputs[0].dataType);e.compute(dt(e.inputs[0],"Clip",a=>`clamp(${a}, vec4<${i}>(uniforms.min), vec4<${i}>(uniforms.max))`,void 0,r.cacheKey,void 0,[{type:e.inputs[0].dataType,data:r.min},{type:e.inputs[0].dataType,data:r.max}],[{name:"min",type:i},{name:"max",type:i}]),{inputs:[0]})},ll=e=>{e.compute(dt(e.inputs[0],"Ceil","ceil"))},dl=e=>{e.compute(dt(e.inputs[0],"Cos","cos"))},pl=e=>{e.compute(dt(e.inputs[0],"Cosh","cosh"))},vn=e=>He(e),cl=(e,t)=>{let r=Mt(e.inputs[0].dataType);e.compute(dt(e.inputs[0],"Elu",i=>`elu_vf32(${i})`,`
  const elu_alpha_ = ${r}(${t.alpha});

  fn elu_f32(a: ${r}) -> ${r} {
  return select((exp(a) - 1.0) * elu_alpha_, a, a >= 0.0);
  }

  fn elu_vf32(v: vec4<${r}>) -> vec4<${r}> {
  return vec4(elu_f32(v.x), elu_f32(v.y), elu_f32(v.z), elu_f32(v.w));
  }`,t.cacheKey))},Zn=(e="f32")=>`
const r0: ${e} = 0.3275911;
const r1: ${e} = 0.254829592;
const r2: ${e} = -0.284496736;
const r3: ${e} = 1.421413741;
const r4: ${e} = -1.453152027;
const r5: ${e} = 1.061405429;

fn erf_vf32(v: vec4<${e}>) -> vec4<${e}> {
  let absv = abs(v);
  let x = 1.0 / (1.0 + r0 * absv);
  return sign(v) * (1.0 - ((((r5 * x + r4) * x + r3) * x + r2) * x + r1) * x * exp(-absv * absv));
}`,fl=e=>{let t=Mt(e.inputs[0].dataType);e.compute(dt(e.inputs[0],"Erf",r=>`erf_vf32(${r})`,Zn(t)))},hl=e=>{e.compute(dt(e.inputs[0],"Exp","exp"))},ml=e=>{e.compute(dt(e.inputs[0],"Floor","floor"))},gl=e=>{let t=Mt(e.inputs[0].dataType);e.compute(dt(e.inputs[0],"Gelu",r=>`0.5 * ${r} * (1.0 + erf_vf32(${r} * 0.7071067811865475))`,Zn(t)))},yl=(e,t)=>{let r=Mt(e.inputs[0].dataType);e.compute(dt(e.inputs[0],"LeakyRelu",i=>`select(leaky_relu_alpha_ * ${i}, ${i}, ${i} >= vec4<${r}>(0.0))`,`const leaky_relu_alpha_ = ${r}(${t.alpha});`,t.cacheKey))},wl=e=>{e.compute(dt(e.inputs[0],"Not",t=>`!${t}`))},bl=e=>{e.compute(dt(e.inputs[0],"Neg",t=>`-${t}`))},_l=e=>{e.compute(dt(e.inputs[0],"Reciprocal",t=>`1.0/${t}`))},vl=e=>{let t=Mt(e.inputs[0].dataType);e.compute(dt(e.inputs[0],"Relu",r=>`select(vec4<${t}>(0.0), ${r}, ${r} > vec4<${t}>(0.0))`))},$l=e=>{e.compute(dt(e.inputs[0],"Sigmoid",t=>`(1.0 / (1.0 + exp(-${t})))`))},xl=e=>He(e),Tl=(e,t)=>{let r=Mt(e.inputs[0].dataType);e.compute(dt(e.inputs[0],"HardSigmoid",i=>`max(vec4<${r}>(0.0), min(vec4<${r}>(1.0), ${t.alpha} * ${i} + vec4<${r}>(${t.beta})))`,void 0,t.cacheKey))},El=e=>{let t=Mt(e.inputs[0].dataType);e.compute(dt(e.inputs[0],"HardSwish",r=>`${r} * max(vec4<${t}>(0.0), min(vec4<${t}>(1.0), vec4<${t}>(${t}(1.0 / 6.0)) * ${r} + vec4<${t}>(0.5)))`))},Sl=e=>{e.compute(dt(e.inputs[0],"Sin","sin"))},kl=e=>{e.compute(dt(e.inputs[0],"Sinh","sinh"))},Il=e=>{e.compute(dt(e.inputs[0],"Sqrt","sqrt"))},Al=e=>{e.compute(dt(e.inputs[0],"Tan","tan"))},xs=e=>`sign(${e}) * (1 - exp(-2 * abs(${e}))) / (1 + exp(-2 * abs(${e})))`,Cl=e=>{e.compute(dt(e.inputs[0],"Tanh",xs))},Ts=(e="f32")=>`
const fast_gelu_a: ${e} = 0.5;
const fast_gelu_b: ${e} = 0.7978845608028654;
const fast_gelu_c: ${e} = 0.035677408136300125;

fn tanh_v(v: vec4<${e}>) -> vec4<${e}> {
  return ${xs("v")};
}
`,Es=e=>`(fast_gelu_a + fast_gelu_a * tanh_v(${e} * (fast_gelu_c * ${e} * ${e} + fast_gelu_b))) * ${e}`,Ol=e=>{let t=Mt(e.inputs[0].dataType);e.compute(dt(e.inputs[0],"FastGelu",Es,Ts(t),void 0,e.inputs[0].dataType))},zl=(e,t)=>{let r=Mt(e.inputs[0].dataType);return e.compute(dt(e.inputs[0],"ThresholdedRelu",i=>`select(vec4<${r}>(0.0), ${i}, ${i} > thresholded_relu_alpha_)`,`const thresholded_relu_alpha_ = vec4<${r}>(${t.alpha});`,t.cacheKey)),0},Rl=e=>{e.compute(dt(e.inputs[0],"Log","log"))},Bl=(e,t)=>`
const alpha = vec4<${e}>(${t});
const one = ${e}(1.0);
const zero = ${e}(0.0);

fn quick_gelu_impl(x: vec4<${e}>) -> vec4<${e}> {
  let v = x *alpha;
  var x1 : vec4<${e}>;
  for (var i = 0; i < 4; i = i + 1) {
    if (v[i] >= zero) {
      x1[i] = one / (one + exp(-v[i]));
    } else {
      x1[i] = one - one / (one + exp(v[i]));
    }
  }
  return x * x1;
}
`,Ml=e=>`quick_gelu_impl(${e})`,Dl=(e,t)=>{let r=Mt(e.inputs[0].dataType);e.compute(dt(e.inputs[0],"QuickGelu",Ml,Bl(r,t.alpha),t.cacheKey,e.inputs[0].dataType))}}),Pl,Ul,Ll,Zm=x(()=>{"use strict";Me(),X(),Ss(),Pl=e=>{if(e[0].dims.length!==3)throw new Error("input should have 3 dimensions");if(![2560,5120,10240].includes(e[0].dims[2]))throw new Error("hidden state should be 2560, 5120 or 10240");if(e[1].dims.length!==1)throw new Error("bias is expected to have 1 dimensions");if(e[0].dims[2]!==e[1].dims[0])throw new Error("last dimension of input and bias are not the same")},Ul=e=>{let t=e[0].dims.slice();t[2]=t[2]/2;let r=$("input",e[0].dataType,e[0].dims,4),i=$("bias",e[0].dataType,[e[0].dims[2]],4),a=k("output",e[0].dataType,t,4),n=Z.size(t)/4,s=Ot(e[0].dataType);return{name:"BiasSplitGelu",getRunData:()=>({outputs:[{dims:t,dataType:e[0].dataType}],dispatchGroup:{x:Math.ceil(n/64)}}),getShaderSource:o=>`
  const M_SQRT2 = sqrt(2.0);
  const halfChannels = ${e[0].dims[2]/4/2}u;

  ${o.declareVariables(r,i,a)}

  ${Zn(s)}

  ${o.mainStart()}
    ${o.guardAgainstOutOfBoundsWorkgroupSizes(n)}
    let biasIdx = global_idx % halfChannels;
    let batchIndex = global_idx / halfChannels;
    let inputOffset = biasIdx + batchIndex * halfChannels * 2;
    let valueLeft = input[inputOffset] + bias[biasIdx];
    let valueRight = input[inputOffset + halfChannels] + bias[biasIdx + halfChannels];
    let geluRight = valueRight * 0.5 * (erf_vf32(valueRight / M_SQRT2) + 1);

    ${a.setByOffset("global_idx","valueLeft * geluRight")}
  }`}},Ll=e=>{Pl(e.inputs),e.compute(Ul(e.inputs))}}),Nl,Fl,Yr,Vl,ql,Gl,Wl,jl,Hl,Kl,Zl,Xl,Ql,Xm=x(()=>{"use strict";Ce(),Me(),X(),Nl=(e,t,r,i,a,n,s,o,u,l,c,m)=>{let g,b;typeof o=="string"?g=b=(v,M)=>`${o}((${v}),(${M}))`:typeof o=="function"?g=b=o:(g=o.scalar,b=o.vector);let w=k("outputData",c,i.length,4),I=$("aData",u,t.length,4),R=$("bData",l,r.length,4),T;if(a)if(n){let v=Z.size(t)===1,M=Z.size(r)===1,D=t.length>0&&t[t.length-1]%4===0,P=r.length>0&&r[r.length-1]%4===0;v||M?T=w.setByOffset("global_idx",b(v?`${I.type.value}(${I.getByOffset("0")}.x)`:I.getByOffset("global_idx"),M?`${R.type.value}(${R.getByOffset("0")}.x)`:R.getByOffset("global_idx"))):T=`
            let outputIndices = ${w.offsetToIndices("global_idx * 4u")};
            let offsetA = ${I.broadcastedIndicesToOffset("outputIndices",w)};
            let offsetB = ${R.broadcastedIndicesToOffset("outputIndices",w)};
            ${w.setByOffset("global_idx",b(s||D?I.getByOffset("offsetA / 4u"):`${I.type.value}(${I.getByOffset("offsetA / 4u")}[offsetA % 4u])`,s||P?R.getByOffset("offsetB / 4u"):`${R.type.value}(${R.getByOffset("offsetB / 4u")}[offsetB % 4u])`))}
          `}else T=w.setByOffset("global_idx",b(I.getByOffset("global_idx"),R.getByOffset("global_idx")));else{if(!n)throw new Error("no necessary to use scalar implementation for element-wise binary op implementation.");let v=(M,D,P="")=>{let V=`aData[indexA${D}][componentA${D}]`,H=`bData[indexB${D}][componentB${D}]`;return`
            let outputIndices${D} = ${w.offsetToIndices(`global_idx * 4u + ${D}u`)};
            let offsetA${D} = ${I.broadcastedIndicesToOffset(`outputIndices${D}`,w)};
            let offsetB${D} = ${R.broadcastedIndicesToOffset(`outputIndices${D}`,w)};
            let indexA${D} = offsetA${D} / 4u;
            let indexB${D} = offsetB${D} / 4u;
            let componentA${D} = offsetA${D} % 4u;
            let componentB${D} = offsetB${D} % 4u;
            ${M}[${D}] = ${P}(${g(V,H)});
          `};c===9?T=`
            var data = vec4<u32>(0);
            ${v("data",0,"u32")}
            ${v("data",1,"u32")}
            ${v("data",2,"u32")}
            ${v("data",3,"u32")}
            outputData[global_idx] = dot(vec4<u32>(0x1, 0x100, 0x10000, 0x1000000), vec4<u32>(data));`:T=`
            ${v("outputData[global_idx]",0)}
            ${v("outputData[global_idx]",1)}
            ${v("outputData[global_idx]",2)}
            ${v("outputData[global_idx]",3)}
          `}return`
        ${e.registerUniform("vec_size","u32").declareVariables(I,R,w)}

        ${m??""}

        ${e.mainStart()}
        ${e.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.vec_size")}
        ${T}
      }`},Fl=(e,t,r,i,a,n,s=r.dataType)=>{let o=r.dims.map(Number),u=i.dims.map(Number),l=!Z.areEqual(o,u),c=o,m=Z.size(o),g=!1,b=!1,w=[l];if(l){let I=xr.calcShape(o,u,!1);if(!I)throw new Error("Can't perform binary op on the given tensors");c=I.slice(),m=Z.size(c);let R=Z.size(o)===1,T=Z.size(u)===1,v=o.length>0&&o[o.length-1]%4===0,M=u.length>0&&u[u.length-1]%4===0;w.push(R),w.push(T),w.push(v),w.push(M);let D=1;for(let P=1;P<c.length;P++){let V=o[o.length-P],H=u[u.length-P];if(V===H)D*=V;else break}D%4===0?(b=!0,g=!0):(R||T||v||M)&&(g=!0)}else g=!0;return w.push(g),{name:e,shaderCache:{hint:t+w.map(I=>I.toString()).join("_"),inputDependencies:["rank","rank"]},getShaderSource:I=>Nl(I,o,u,c,g,l,b,a,r.dataType,i.dataType,s,n),getRunData:()=>({outputs:[{dims:c,dataType:s}],dispatchGroup:{x:Math.ceil(m/64/4)},programUniforms:[{type:12,data:Math.ceil(Z.size(c)/4)},...$e(o,u,c)]})}},Yr=(e,t,r,i,a,n)=>{e.compute(Fl(t,a??"",e.inputs[0],e.inputs[1],r,i,n))},Vl=e=>{Yr(e,"Add",(t,r)=>`${t}+${r}`)},ql=e=>{Yr(e,"Div",(t,r)=>`${t}/${r}`)},Gl=e=>{Yr(e,"Equal",{scalar:(t,r)=>`u32(${t}==${r})`,vector:(t,r)=>`vec4<u32>(${t}==${r})`},void 0,void 0,9)},Wl=e=>{Yr(e,"Mul",(t,r)=>`${t}*${r}`)},jl=e=>{let t=$("input",e.inputs[0].dataType,e.inputs[0].dims).type.value;Yr(e,"Pow",{scalar:(r,i)=>`pow_custom(${r},${i})`,vector:(r,i)=>`pow_vector_custom(${r},${i})`},`
    fn pow_custom(a : ${t}, b : ${t}) -> ${t} {
      if (b == ${t}(0.0)) {
        return ${t}(1.0);
      } else if (a < ${t}(0.0) && f32(b) != floor(f32(b))) {
        return ${t}(pow(f32(a), f32(b))); // NaN
      }
      return select(sign(a), ${t}(1.0), round(f32(abs(b) % ${t}(2.0))) != 1.0) * ${t}(${t==="i32"?"round":""}(pow(f32(abs(a)), f32(b))));
    }
    fn pow_vector_custom(a : vec4<${t}>, b : vec4<${t}>) -> vec4<${t}> {
      // TODO: implement vectorized pow
      return vec4<${t}>(pow_custom(a.x, b.x), pow_custom(a.y, b.y), pow_custom(a.z, b.z), pow_custom(a.w, b.w));
    }
      `)},Hl=e=>{Yr(e,"Sub",(t,r)=>`${t}-${r}`)},Kl=e=>{Yr(e,"Greater",{scalar:(t,r)=>`u32(${t}>${r})`,vector:(t,r)=>`vec4<u32>(${t}>${r})`},void 0,void 0,9)},Zl=e=>{Yr(e,"Less",{scalar:(t,r)=>`u32(${t}<${r})`,vector:(t,r)=>`vec4<u32>(${t}<${r})`},void 0,void 0,9)},Xl=e=>{Yr(e,"GreaterOrEqual",{scalar:(t,r)=>`u32(${t}>=${r})`,vector:(t,r)=>`vec4<u32>(${t}>=${r})`},void 0,void 0,9)},Ql=e=>{Yr(e,"LessOrEqual",{scalar:(t,r)=>`u32(${t}<=${r})`,vector:(t,r)=>`vec4<u32>(${t}<=${r})`},void 0,void 0,9)}}),Yl,Jl,ed,td,Qm=x(()=>{"use strict";Ce(),Me(),xt(),X(),Yl=(e,t)=>{if(!e||e.length<1)throw new Error("too few inputs");let r=0,i=e[r],a=i.dataType,n=i.dims.length;e.forEach((s,o)=>{if(o!==r){if(s.dataType!==a)throw new Error("input tensors should be one type");if(s.dims.length!==n)throw new Error("input tensors should have the same shape");s.dims.forEach((u,l)=>{if(l!==t&&u!==i.dims[l])throw new Error("non concat dimensions must match")})}})},Jl=(e,t,r,i,a=0)=>{let n=e.reduce((T,v)=>T+Z.size(v.dims),0),s=new Array(e.length),o=new Array(e.length),u=new Array(e.length),l=0,c=a,m=[],g=[],b=[{type:12,data:n}];for(let T=0;T<e.length;++T)s[T]=l,o[T]=c,l+=Z.size(e[T].dims),c+=e[T].dims[t],g.push(e[T].dims.length),u[T]=$(`input${T}`,i,g[T]),m.push("rank"),b.push({type:12,data:s[T]}),b.push({type:12,data:o[T]});for(let T=0;T<e.length;++T)b.push(...$e(e[T].dims));b.push(...$e(r));let w=k("output",i,r.length),I=u.map((T,v)=>{let M=`
        let inputOffset = ${`global_idx - uniforms.inputOffset${v}`};
        var outputIndices = ${T.offsetToIndices("inputOffset")};
        ${w.indicesGet("outputIndices",t)} += uniforms.outputAxisOffset${v};
        ${w.setByIndices("outputIndices",T.getByOffset("inputOffset"))}`;return e.length===1?M:v===0?`if (inputIndex == 0u) {${M}}`:v===e.length-1?`else {${M}}`:`else if (inputIndex == ${v}u) {${M}}`}).join(`
`),R=T=>`

  ${(()=>{T.registerUniform("outputSize","u32");for(let v=0;v<e.length;v++)T.registerUniform(`inputOffset${v}`,"u32"),T.registerUniform(`outputAxisOffset${v}`,"u32");return T.declareVariables(...u,w)})()}

  fn calculateInputIndex(global_idx: u32) -> u32 {
    ${u.slice(1).map((v,M)=>`if (global_idx < uniforms.inputOffset${M+1}) {
      return ${M}u;
    }`).join(`
`)}
    return ${e.length-1}u;
  }

  ${T.mainStart()}
    ${T.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}

    let inputIndex = calculateInputIndex(global_idx);
    ${I}
  }`;return{name:"Concat",shaderCache:{hint:`${t}`,inputDependencies:m},getRunData:()=>({outputs:[{dims:r,dataType:i}],dispatchGroup:{x:Math.ceil(n/64)},programUniforms:b}),getShaderSource:R}},ed=(e,t)=>{let r=e.inputs,i=r[0].dims,a=Z.normalizeAxis(t.axis,i.length);Yl(r,a);let n=i.slice();n[a]=r.reduce((l,c)=>l+(c.dims.length>a?c.dims[a]:0),0);let s=r.filter(l=>Z.size(l.dims)>0);if(s.length===0){e.output(0,n);return}let o=e.deviceLimits.maxStorageBuffersPerShaderStage-1,u=0;for(let l=0;l<s.length;l+=o){let c=s.slice(l,l+o);e.compute(Jl(c,a,n,r[0].dataType,u),{inputs:c,outputs:[0]}),u+=c.reduce((m,g)=>m+g.dims[a],0)}},td=e=>He({axis:e.axis})}),Va,qa,Ga,ks,Wa=x(()=>{"use strict";Ce(),Me(),Va=(e,t,r="f32")=>{switch(e.activation){case"Relu":return`value = max(value, ${t}(0.0));`;case"Sigmoid":return`value = (${t}(1.0) / (${t}(1.0) + exp(-value)));`;case"Clip":return`value = clamp(value, ${t}(${r}(uniforms.clip_min)), ${t}(${r}(uniforms.clip_max)));`;case"HardSigmoid":return`value = max(${t}(0.0), min(${t}(1.0), ${r}(uniforms.alpha) * value + ${r}(uniforms.beta)));`;case"LeakyRelu":return`value = select(${r}(uniforms.alpha) * value, value, value >= ${t}(0.0));`;case"Tanh":return`let e2x = exp(-2.0 * abs(value));
              value = sign(value) * (1.0 - e2x) / (1.0 + e2x);
        `;case"":return"";default:throw new Error(`Unsupported activation ${e.activation}`)}},qa=(e,t)=>{e.activation==="Clip"?t.push({type:1,data:e.clipMax},{type:1,data:e.clipMin}):e.activation==="HardSigmoid"?t.push({type:1,data:e.alpha},{type:1,data:e.beta}):e.activation==="LeakyRelu"&&t.push({type:1,data:e.alpha})},Ga=(e,t)=>{e.activation==="Clip"?t.push({name:"clip_max",type:"f32"},{name:"clip_min",type:"f32"}):e.activation==="HardSigmoid"?t.push({name:"alpha",type:"f32"},{name:"beta",type:"f32"}):e.activation==="LeakyRelu"&&t.push({name:"alpha",type:"f32"})},ks=e=>{let t=(e==null?void 0:e.activation)||"";if(t==="HardSigmoid"){let[r,i]=(e==null?void 0:e.activation_params)||[.2,.5];return{activation:t,alpha:r,beta:i}}else if(t==="Clip"){let[r,i]=(e==null?void 0:e.activation_params)||[Mi,fi];return{activation:t,clipMax:i,clipMin:r}}else if(t==="LeakyRelu"){let[r]=(e==null?void 0:e.activation_params)||[.01];return{activation:t,alpha:r}}return{activation:t}}}),rr,rd,Is=x(()=>{"use strict";rr=(e,t)=>{switch(e){case 1:return t;case 2:return`vec2<${t}>`;case 3:return`vec3<${t}>`;case 4:return`vec4<${t}>`;default:throw new Error(`${e}-component is not supported.`)}},rd=e=>`
      ${e?"value = value + getBiasByOutputCoords(coords);":""}
      `}),id,Ym=x(()=>{"use strict";id=e=>`
fn getIndexFromCoords4D(coords : vec4<i32>, shape : vec4<i32>) -> i32 {
  return dot(coords, vec4<i32>(
      shape.y * shape.z * shape.w, shape.z * shape.w, shape.w, 1));
}
fn getOutputIndexFromCoords(coords : vec4<i32>) -> i32 {
  return dot(coords, vec4<i32>(
    i32(${e}.x), i32(${e}.y), i32(${e}.z), 1));
}
`}),$n,As,Cs=x(()=>{"use strict";Ce(),Me(),X(),Wa(),$n=(e,t,r,i,a)=>{let n=i-r;return`
      ${Array.from({length:r}).map((s,o)=>`
      if (${y(t.shape,o,t.rank)} != 1) {
        ${t.indicesSet(e,o,y(a,o+n,i))}
      } else {
        ${t.indicesSet(e,o,0)}
      }`).join("")}
`},As=(e,t,r,i,a=!1,n)=>{let s=e[0].dims,o=e[1].dims,u=s[s.length-2],l=o[o.length-1],c=s[s.length-1],m=_t(l),g=_t(c),b=_t(u),w=Z.size(r)/m/b,I=e.length>2,R=i?i.slice(0,-2):r.slice(0,-2),T=[Z.size(R),u,l],v=[{type:12,data:w},{type:12,data:u},{type:12,data:l},{type:12,data:c}];qa(t,v),v.push(...$e(R,s,o)),I&&v.push(...$e(e[2].dims)),v.push(...$e(T));let M=D=>{let P=te("batch_dims",e[0].dataType,R.length),V=$("a",e[0].dataType,s.length,g),H=$("b",e[1].dataType,o.length,m),J=k("output",e[0].dataType,T.length,m),se=Ot(J.type.tensor),me=Va(t,J.type.value,se),Oe=[V,H],ve="";if(I){let ot=a?m:1;Oe.push($("bias",e[2].dataType,e[2].dims.length,ot)),ve=`${a?`value += bias[col / ${ot}];`:`value += ${J.type.value}(bias[row + i]);`}`}let Ee=[{name:"output_size",type:"u32"},{name:"M",type:"u32"},{name:"N",type:"u32"},{name:"K",type:"u32"}];Ga(t,Ee);let it=()=>{let ot=`var a_data: ${V.type.value};`;for(let Le=0;Le<g;Le++)ot+=`
              let b_data${Le} = b[(b_offset + (k + ${Le}) * uniforms.N + col) / ${m}];`;for(let Le=0;Le<b;Le++){ot+=`a_data = a[(a_offset + (row + ${Le}) * uniforms.K + k) / ${g}];`;for(let We=0;We<g;We++)ot+=`
            values[${Le}] = fma(${H.type.value}(a_data${g===1?"":`[${We}]`}), b_data${We}, values[${Le}]);
`}return ot};return`
  ${D.registerUniforms(Ee).registerInternalVariables(P).declareVariables(...Oe,J)}
  ${D.mainStart()}
    ${D.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
    let col = (global_idx % (uniforms.N / ${m})) * ${m};
    var index1 = global_idx / (uniforms.N / ${m});
    let stride1 = uniforms.M / ${b};
    let row = (index1 % stride1) * ${b};
    let batch = index1 / stride1;

    ${r.length===2?"":`let batch_indices = ${P.offsetToIndices("batch")};`}

    var a_indices: ${V.type.indices};
    ${$n("a_indices",V,V.rank-2,P.rank,"batch_indices")}
    ${V.indicesSet("a_indices",V.rank-2,0)}
    ${V.indicesSet("a_indices",V.rank-1,0)}
    let a_offset = ${V.indicesToOffset("a_indices")};

    var b_indices: ${H.type.indices};
    ${$n("b_indices",H,H.rank-2,P.rank,"batch_indices")}
    ${H.indicesSet("b_indices",H.rank-2,0)}
    ${H.indicesSet("b_indices",H.rank-1,0)}
    let b_offset = ${H.indicesToOffset("b_indices")};
    var values: array<${J.type.value}, ${b}>;
    for (var k: u32 = 0u; k < uniforms.K; k = k + ${g}) {
      ${it()}
    }
    for (var i = 0u; i < ${b}u; i++) {
      var value = values[i];
      ${ve}
      ${me}
      let cur_indices = ${J.type.indices}(batch, row + i, col);
      let offset = ${J.indicesToOffset("cur_indices")};
      ${J.setByOffset(`offset / ${m}`,"value")};
    }
  }
  `};return{name:"MatMulNaive",shaderCache:{hint:`${t.activation};${m};${g};${b};${a}`,inputDependencies:I?["rank","rank","rank"]:["rank","rank"]},getRunData:()=>({outputs:[{dims:n?n(r):r,dataType:e[0].dataType}],dispatchGroup:{x:Math.ceil(w/64)},programUniforms:v}),getShaderSource:M}}}),ad,nd,Os,zs,sd,Rs,od,Xn,Bs=x(()=>{"use strict";Ce(),Me(),X(),Wa(),Cs(),Is(),ad=(e,t)=>e?`
        mm_Asub[inputRow][inputCol] = mm_readA(batch,
          kStart + inputRow,
          globalRowStart / innerElementSize + inputCol${t?", batchIndices":""});
        `:`
        mm_Asub[inputRow][inputCol] = mm_readA(batch,
          globalRow + innerRow,
          kStart / innerElementSize + inputCol${t?", batchIndices":""});
        `,nd=(e,t)=>e?`
        let ACached0 = mm_Asub[k * innerElementSize][localRow];
        let ACached1 = mm_Asub[k * innerElementSize + 1][localRow];
        let ACached2 = mm_Asub[k * innerElementSize + 2][localRow];
        ${t===3?"":"let ACached3 = mm_Asub[k * innerElementSize + 3][localRow];"}
        for (var i = 0; i < rowPerThread; i = i + 1) {
          acc[i] = BCached0 * ACached0[i] + acc[i];
          acc[i] = BCached1 * ACached1[i] + acc[i];
          acc[i] = BCached2 * ACached2[i] + acc[i];
          ${t===3?"":"acc[i] = BCached3 * ACached3[i] + acc[i];"}
        }`:`
        for (var i = 0; i < rowPerThread; i = i + 1) {
          let ACached = mm_Asub[tileRow + i][k];
          acc[i] = BCached0 * ACached.x + acc[i];
          acc[i] = BCached1 * ACached.y + acc[i];
          acc[i] = BCached2 * ACached.z + acc[i];
          ${t===3?"":"acc[i] = BCached3 * ACached.w + acc[i];"}
        }`,Os=(e,t,r="f32",i,a=!1,n=32,s=!1,o=32)=>{let u=t[1]*e[1],l=t[0]*e[0],c=a?u:n,m=a?n:u,g=c/t[0],b=n/t[1];if(!((a&&g===4&&e[1]===4||!a&&(g===3||g===4))&&c%t[0]===0&&n%t[1]===0&&e[0]===4))throw new Error(`If transposeA ${a} is true, innerElementSize ${g} and workPerThread[1] ${e[1]} must be 4.
      Otherwise, innerElementSize ${g} must be 3 or 4.
  tileAWidth ${c} must be divisible by workgroupSize[0]${t[0]}. tileInner ${n} must be divisible by workgroupSize[1] ${t[1]}. colPerThread ${e[0]} must be 4.`);return`
var<workgroup> mm_Asub: array<array<vec${g}<${r}>, ${c/g}>, ${m}>;
var<workgroup> mm_Bsub: array<array<vec4<${r}>, ${l/e[0]}>, ${n}>;

const rowPerThread = ${e[1]};
const colPerThread = ${e[0]};
const innerElementSize = ${g};
const tileInner = ${n};

@compute @workgroup_size(${t[0]}, ${t[1]}, ${t[2]})
fn main(@builtin(local_invocation_id) localId : vec3<u32>,
        @builtin(global_invocation_id) globalId : vec3<u32>,
        @builtin(workgroup_id) workgroupId : vec3<u32>) {
  let localRow = i32(localId.y);
  let tileRow = localRow * rowPerThread;
  let tileCol = i32(localId.x);

  let globalRow =i32(globalId.y) * rowPerThread;
  let globalCol = i32(globalId.x);
  let batch = ${s?"0":"i32(globalId.z)"};
  ${i?`let batchIndices = ${i.offsetToIndices("u32(batch)")};`:""}
  let globalRowStart = i32(workgroupId.y) * ${u};

  let num_tiles = ${s?`${Math.ceil(o/n)}`:"(uniforms.dim_inner - 1) / tileInner + 1"};
  var kStart = ${s?`i32(globalId.z) * ${o}`:"0"};

  var acc: array<vec4<${r}>, rowPerThread>;

  // Loop over shared dimension.
  let tileRowB = localRow * ${b};
  for (var t = 0; t < num_tiles; t = t + 1) {
      // Load one tile of A into local memory.
      for (var innerRow = 0; innerRow < rowPerThread; innerRow = innerRow + 1) {
          let inputRow = tileRow + innerRow;
          let inputCol = tileCol;
          ${ad(a,i)}
      }

      // Load one tile of B into local memory.
      for (var innerRow = 0; innerRow < ${b}; innerRow = innerRow + 1) {
          let inputRow = tileRowB + innerRow;
          let inputCol = tileCol;
          mm_Bsub[inputRow][inputCol] = mm_readB(batch, kStart + inputRow, globalCol${i?", batchIndices":""});
      }
      kStart = kStart + tileInner;
      workgroupBarrier();

      // Compute acc values for a single thread.
      for (var k = 0; k < tileInner / innerElementSize; k = k + 1) {
          let BCached0 = mm_Bsub[k * innerElementSize][tileCol];
          let BCached1 = mm_Bsub[k * innerElementSize + 1][tileCol];
          let BCached2 = mm_Bsub[k * innerElementSize + 2][tileCol];
          ${g===3?"":"let BCached3 = mm_Bsub[k * innerElementSize + 3][tileCol];"}

          ${nd(a,g)}
      }

      workgroupBarrier();
  }

  for (var innerRow = 0; innerRow < rowPerThread; innerRow = innerRow + 1) {
      mm_write(batch, globalRow + innerRow, globalCol, acc[innerRow]);
  }
}`},zs=(e,t)=>e?`
            mm_Asub[inputRow][inputCol] = mm_readA(batch,
              kStart + inputRow,
              globalRowStart + inputCol${t?", batchIndices":""});
            `:`
            mm_Asub[inputRow][inputCol] = mm_readA(batch,
              globalRowStart + inputRow,
              kStart + inputCol${t?", batchIndices":""});
            `,sd=e=>e?"let ACached = mm_Asub[k][tileRow + innerRow];":"let ACached = mm_Asub[tileRow + innerRow][k];",Rs=(e,t,r="f32",i,a=!1,n=32,s=!1,o=32,u=!1)=>{let l=e[1]*t[1],c=e[0]*t[0],m=a?l:n,g=a?n:l;if(!(g%t[1]===0&&m%t[0]===0&&n%t[1]===0))throw new Error(`tileAHight ${g} must be divisible by workgroupSize[1]${t[1]}, tileAWidth ${m} must be divisible by workgroupSize[0]${t[0]}, tileInner ${n} must be divisible by workgroupSize[1]${t[1]}`);let b=g/t[1],w=m/t[0],I=n/t[1],R=u?`
    let localRow = i32(localId.y);
    let localCol = i32(localId.x);
    let globalRowStart = i32(workgroupId.y) * ${l};
    let globalColStart = i32(workgroupId.x) * ${c};

    // Loop over shared dimension.
    for (var t = 0; t < num_tiles; t = t + 1) {
      // Load one tile of A into local memory.
      for (var inputRow = localRow; inputRow < ${g}; inputRow = inputRow + ${t[1]}) {
        for (var inputCol = localCol; inputCol < ${m}; inputCol = inputCol + ${t[0]}) {
          ${zs(a,i)}
        }
      }
      // Load one tile of B into local memory.
      for (var inputRow = localRow; inputRow < ${n}; inputRow = inputRow + ${t[1]}) {
            for (var inputCol = localCol; inputCol < ${c}; inputCol = inputCol + ${t[0]}) {
          mm_Bsub[inputRow][inputCol] = mm_readB(batch,
            kStart + inputRow,
            globalColStart + inputCol${i?", batchIndices":""});
        }
      }
      kStart = kStart + tileInner;
      workgroupBarrier();

      // Compute acc values for a single thread.
      var BCached : array<${r}, colPerThread>;
      for (var k = 0; k < tileInner; k = k + 1) {
        for (var inner = 0; inner < colPerThread; inner = inner + 1) {
          BCached[inner] = mm_Bsub[k][localCol + inner * ${t[0]}];
        }
        for (var innerRow = 0; innerRow < rowPerThread; innerRow = innerRow + 1) {
          let ACached = ${a?`mm_Asub[k][localRow + innerRow * ${t[1]}];`:`mm_Asub[localRow + innerRow * ${t[1]}][k];`}
          for (var innerCol = 0; innerCol < colPerThread; innerCol = innerCol + 1) {
            acc[innerRow][innerCol] = acc[innerRow][innerCol] +
                ACached * BCached[innerCol];
          }
        }
      }
      workgroupBarrier();
    }
    for (var innerRow = 0; innerRow < rowPerThread; innerRow = innerRow + 1) {
      let gRow = globalRowStart + localRow + innerRow * ${t[1]};
      for (var innerCol = 0; innerCol < colPerThread; innerCol = innerCol + 1) {
        let gCol = globalColStart + localCol + innerCol * ${t[0]};
        mm_write(batch, gRow, gCol, acc[innerRow][innerCol]);
      }
    }
    `:`
let tileRow = i32(localId.y) * rowPerThread;
let tileCol = i32(localId.x) * colPerThread;

let globalRow = i32(globalId.y) * rowPerThread;
let globalCol = i32(globalId.x) * colPerThread;
let globalRowStart = i32(workgroupId.y) * ${l};

let tileRowA = i32(localId.y) * ${b};
let tileColA = i32(localId.x) * ${w};
let tileRowB = i32(localId.y) * ${I};
// Loop over shared dimension.
for (var t = 0; t < num_tiles; t = t + 1) {
  // Load one tile of A into local memory.
  for (var innerRow = 0; innerRow < ${b}; innerRow = innerRow + 1) {
    for (var innerCol = 0; innerCol < ${w}; innerCol = innerCol + 1) {
      let inputRow = tileRowA + innerRow;
      let inputCol = tileColA + innerCol;
      ${zs(a,i)}
    }
  }

  // Load one tile of B into local memory.
  for (var innerRow = 0; innerRow < ${I}; innerRow = innerRow + 1) {
    for (var innerCol = 0; innerCol < colPerThread; innerCol = innerCol + 1) {
      let inputRow = tileRowB + innerRow;
      let inputCol = tileCol + innerCol;
      mm_Bsub[inputRow][inputCol] = mm_readB(batch,
        kStart + inputRow,
        globalCol + innerCol${i?", batchIndices":""});
    }
  }
  kStart = kStart + tileInner;
  workgroupBarrier();

  // Compute acc values for a single thread.
  var BCached : array<${r}, colPerThread>;
  for (var k = 0; k < tileInner; k = k + 1) {
    for (var inner = 0; inner < colPerThread; inner = inner + 1) {
      BCached[inner] = mm_Bsub[k][tileCol + inner];
    }

    for (var innerRow = 0; innerRow < rowPerThread; innerRow = innerRow + 1) {
      ${sd(a)}
      for (var innerCol = 0; innerCol < colPerThread; innerCol = innerCol + 1) {
        acc[innerRow][innerCol] = acc[innerRow][innerCol] + ACached * BCached[innerCol];
      }
    }
  }

  workgroupBarrier();
}

for (var innerRow = 0; innerRow < rowPerThread; innerRow = innerRow + 1) {
  for (var innerCol = 0; innerCol < colPerThread; innerCol = innerCol + 1) {
    mm_write(batch, globalRow + innerRow, globalCol + innerCol,
        acc[innerRow][innerCol]);
  }
}
`;return`
  var<workgroup> mm_Asub : array<array<${r}, ${m}>, ${g}>;
  var<workgroup> mm_Bsub : array<array<${r}, ${c}>, ${n}>;
  const rowPerThread = ${e[1]};
  const colPerThread = ${e[0]};
  const tileInner = ${n};

@compute @workgroup_size(${t[0]}, ${t[1]}, ${t[2]})
fn main(@builtin(local_invocation_id) localId : vec3<u32>,
        @builtin(global_invocation_id) globalId : vec3<u32>,
        @builtin(workgroup_id) workgroupId : vec3<u32>) {
    let batch = ${s?"0":"i32(globalId.z)"};
    ${i?`let batchIndices = ${i.offsetToIndices("u32(batch)")};`:""}
    let num_tiles = ${s?`${Math.ceil(o/n)}`:"(uniforms.dim_inner - 1) / tileInner + 1"};
    var kStart = ${s?`i32(globalId.z) * ${o}`:"0"};

    var acc : array<array<${r}, colPerThread>, rowPerThread>;
    ${R}
  }
`},od=(e,t,r,i,a=!1)=>{let[n,s,o,u]=i,l=Ot(i[0].type.tensor);return`
    fn mm_readA(batch: i32, row: i32, colIn: i32, batchIndices: ${n.type.indices}) -> ${rr(e,l)} {
      var value = ${rr(e,l)}(0.0);
      let col = colIn * ${e};
      if(row < uniforms.dim_a_outer && col < uniforms.dim_inner)
      {
        var aIndices: ${s.type.indices};
        ${$n("aIndices",s,s.rank-2,n.rank,"batchIndices")}
        ${s.indicesSet("aIndices",s.rank-2,"u32(row)")}
        ${s.indicesSet("aIndices",s.rank-1,"u32(colIn)")}
        value = ${s.getByIndices("aIndices")};
      }
      return value;
    }

    fn mm_readB(batch: i32, row: i32, colIn: i32, batchIndices: ${n.type.indices}) -> ${rr(e,l)} {
      var value = ${rr(e,l)}(0.0);
      let col = colIn * ${e};
      if(row < uniforms.dim_inner && col < uniforms.dim_b_outer)
      {
        var bIndices: ${o.type.indices};
        ${$n("bIndices",o,o.rank-2,n.rank,"batchIndices")}
        ${o.indicesSet("bIndices",o.rank-2,"u32(row)")}
        ${o.indicesSet("bIndices",o.rank-1,"u32(colIn)")}
        value = ${o.getByIndices("bIndices")};
      }
      return value;
    }

    fn mm_write(batch: i32, row: i32, colIn: i32, valueIn: ${rr(e,l)}) {
      let col = colIn * ${e};
      if (row < uniforms.dim_a_outer && col < uniforms.dim_b_outer) {
        var value = valueIn;
        let coords = vec3<i32>(batch, row, colIn);
        ${t?`value = value + ${a?"bias[colIn]":`${rr(e,l)}(bias[row])`};`:""}
        ${r}
        ${u.setByIndices("vec3<u32>(coords)","value")}
      }
    }
    `},Xn=(e,t,r,i,a=!1,n)=>{let s=e[0].dims,o=e[1].dims,u=s.slice(0,-2),l=o.slice(0,-2),c=i?i.slice(0,-2):r.slice(0,-2),m=Z.size(c),g=s[s.length-2],b=s[s.length-1],w=o[o.length-1],I=b%4===0&&w%4===0,R=g<=8?[4,1,1]:[4,4,1],T=[8,8,1],v=[Math.ceil(w/T[0]/R[0]),Math.ceil(g/T[1]/R[1]),Math.ceil(m/T[2]/R[2])],M=I?4:1,D=[...u,g,b/M],P=D.length,V=[...l,b,w/M],H=V.length,J=[m,g,w/M],se=[{type:6,data:g},{type:6,data:w},{type:6,data:b}];qa(t,se),se.push(...$e(c,D,V));let me=["rank","rank"],Oe=e.length>2;Oe&&(se.push(...$e(e[2].dims)),me.push("rank")),se.push(...$e(J));let ve=Ee=>{let it=c.length,ot=te("batchDims",e[0].dataType,it,1),Le=Ot(e[0].dataType),We=$("a",e[0].dataType,P,M),at=$("b",e[1].dataType,H,M),De=k("result",e[0].dataType,J.length,M),Rt=[We,at];if(Oe){let At=a?M:1;Rt.push($("bias",e[2].dataType,e[2].dims.length,At))}let ie=[{name:"dim_a_outer",type:"i32"},{name:"dim_b_outer",type:"i32"},{name:"dim_inner",type:"i32"}];Ga(t,ie);let Ie=Ot(De.type.tensor),ze=Va(t,De.type.value,Ie),he=od(M,Oe,ze,[ot,We,at,De],a);return`
  ${Ee.registerUniforms(ie).registerInternalVariables(ot).declareVariables(...Rt,De)}
  ${he}
  ${I?Os(R,T,Le,ot):Rs(R,T,Le,ot)}
                   `};return{name:"MatMul",shaderCache:{hint:`${R};${t.activation};${I};${a}`,inputDependencies:me},getRunData:()=>({outputs:[{dims:n?n(r):r,dataType:e[0].dataType}],dispatchGroup:{x:v[0],y:v[1],z:v[2]},programUniforms:se}),getShaderSource:ve}}}),ud,ld,Jm=x(()=>{"use strict";Ce(),er(),X(),Wa(),Is(),Ym(),Bs(),ud=(e,t,r,i,a=!1,n,s=4,o=4,u=4,l="f32")=>{let c=se=>{switch(se){case 1:return"resData = x[xIndex];";case 3:return`resData = vec3<${l}>(x[xIndex], x[xIndex + 1], x[xIndex + 2]);`;case 4:return"resData = x[xIndex / 4];";default:throw new Error(`innerElementSize ${se} is not supported.`)}},m=se=>{switch(se){case 1:return"return w[row * i32(uniforms.w_shape[3]) + colIn];";case 4:return"return w[row * i32(uniforms.w_shape[3]) / 4 + colIn];";default:throw new Error(`innerElementSize ${se} is not supported.`)}},g=e?`
    let coord = vec4<i32>(batch, xRow, xCol, xCh);
    `:`
    let coord = vec4<i32>(batch, xCh, xRow, xCol);
    `,b=e?`
    let coords = vec4<i32>(
      batch,
      row / outWidth,
      row % outWidth,
      col);
    `:`
    let coords = vec4<i32>(
      batch,
      row,
      col / outWidth,
      col % outWidth);
    `,w=e?"i32(uniforms.x_shape[1])":"i32(uniforms.x_shape[2])",I=e?"i32(uniforms.x_shape[2])":"i32(uniforms.x_shape[3])",R=e?"row":"col",T=e?"col":"row",v=`
    let inChannels = i32(uniforms.w_shape[2]);
    let outWidth = ${e?"i32(uniforms.result_shape[2])":"i32(uniforms.result_shape[3])"};
    let outRow = ${R} / outWidth;
    let outCol = ${R} % outWidth;

    let WRow = ${T} / (i32(uniforms.w_shape[1]) * inChannels);
    let WCol = ${T} / inChannels % i32(uniforms.w_shape[1]);
    let xRow = outRow * uniforms.stride[0] + uniforms.dilation[0] * WRow - uniforms.pad[0];
    let xCol = outCol * uniforms.stride[1] + uniforms.dilation[1] * WCol - uniforms.pad[1];
    let xCh = ${T} % inChannels;
    var resData = ${rr(s,l)}(0.0);
    // The bounds checking is always needed since we use it to pad zero for
    // the 'same' padding type.
    if (xRow >= 0 && xRow < ${w} && xCol >= 0 && xCol < ${I}) {
      ${g}
      let xIndex = getIndexFromCoords4D(coord, vec4<i32>(uniforms.x_shape));
      ${c(s)}
    }
    return resData;`,M=e?t&&i?`
    let col = colIn * ${s};
    ${v}`:`
    let col = colIn * ${s};
    if (row < uniforms.dim_a_outer && col < uniforms.dim_inner) {
      ${v}
    }
    return ${rr(s,l)}(0.0);`:i&&r?`
    let col = colIn * ${s};
    ${v}`:`
    let col = colIn * ${s};
    if (row < uniforms.dim_inner && col < uniforms.dim_b_outer) {
      ${v}
    }
    return ${rr(s,l)}(0.0);`,D=e?i&&r?m(o):`
    let col = colIn * ${o};
    if (row < uniforms.dim_inner && col < uniforms.dim_b_outer) {
      ${m(o)}
    }
    return ${rr(o,l)}(0.0);`:`
    let col = colIn * ${o};
    if (row < uniforms.dim_inner && col < uniforms.dim_a_outer) {
      ${m(o)}
    }
    return ${rr(o,l)}(0.0);`,P=rr(u,l),V=rr(e?s:o,l),H=rr(e?o:s,l),J=Va(n,P,l);return`
    fn mm_readA(batch: i32, row : i32, colIn : i32) -> ${V} {
      ${e?M:D}
    }

    fn mm_readB(batch: i32, row : i32, colIn : i32) -> ${H} {
      ${e?D:M}
    }

    fn mm_write(batch: i32, row : i32, colIn : i32, valueIn : ${P}) {
      let col = colIn * ${u};
      if (row < uniforms.dim_a_outer && col < uniforms.dim_b_outer)
      {
      var value = valueIn;
      let outWidth = ${e?"i32(uniforms.result_shape[2])":"i32(uniforms.result_shape[3])"};
      ${b}
      ${rd(a)}
      ${J}
      setOutputAtCoords(coords[0], coords[1], coords[2], coords[3], value);
      }
    }`},ld=(e,t,r,i,a,n,s,o,u)=>{let l=t.format==="NHWC",c=l?e[0].dims[3]:e[0].dims[1],m=r[0],g=l?r[2]:r[3],b=l?r[1]:r[2],w=l?r[3]:r[1],I=l&&(c%4===0||c%3===0)&&w%4===0,R=l?w:g*b,T=l?g*b:w,v=[8,8,1],M=i<=8?[4,1,1]:[4,4,1],D=[Math.ceil(R/v[0]/M[0]),Math.ceil(T/v[1]/M[1]),Math.ceil(m/v[2]/M[2])];Ke("verbose",()=>`[conv2d_mm_webgpu] dispatch = ${D}`);let P=I?l&&c%4!==0?3:4:1,V=v[1]*M[1],H=v[0]*M[0],J=Math.max(v[0]*P,v[1]),se=i%V===0,me=a%H===0,Oe=n%J===0,ve=I?[P,4,4]:[1,1,1],Ee=[{type:6,data:i},{type:6,data:a},{type:6,data:n},{type:6,data:[t.pads[0],t.pads[1]]},{type:6,data:t.strides},{type:6,data:t.dilations}];qa(t,Ee),Ee.push(...$e(e[0].dims,e[1].dims));let it=["rank","rank"];s&&(Ee.push(...$e(e[2].dims)),it.push("rank")),Ee.push(...$e(r));let ot=Le=>{let We=[{name:"dim_a_outer",type:"i32"},{name:"dim_b_outer",type:"i32"},{name:"dim_inner",type:"i32"},{name:"pad",type:"i32",length:2},{name:"stride",type:"i32",length:2},{name:"dilation",type:"i32",length:2}];Ga(t,We);let at=I?4:1,De=Ot(e[0].dataType),Rt=`
      fn setOutputAtIndex(flatIndex : i32, value : ${I?`vec4<${De}>`:De}) {
        result[flatIndex] = ${I?`vec4<${De}>`:De}(value);
      }
      fn setOutputAtCoords(d0 : i32, d1 : i32, d2 : i32, d3 : i32, value : ${I?`vec4<${De}>`:De}) {
        let flatIndex = getOutputIndexFromCoords(vec4<i32>(d0, d1, d2, d3));
        setOutputAtIndex(flatIndex ${I?"/ 4":""}, value);
      }`,ie=$("x",e[0].dataType,e[0].dims.length,P===3?1:P),Ie=$("w",e[1].dataType,e[1].dims.length,at),ze=[ie,Ie],he=k("result",e[0].dataType,r.length,at);if(s){let At=$("bias",e[2].dataType,e[2].dims.length,at);ze.push(At),Rt+=`
        fn getBiasByOutputCoords(coords : vec4<i32>) -> ${I?`vec4<${De}>`:De} {
          return bias[coords.${l?"w":"y"}${I?"/ 4":""}];
        }`}return`
        ${id("uniforms.result_strides")}
        //struct Uniforms { xShape : vec4<i32>, wShape : vec4<i32>, outShape : vec4<i32>,
        //  outShapeStrides: vec3<i32>, filterDims : vec2<i32>, pad : vec2<i32>, stride : vec2<i32>,
        //  dilation : vec2<i32>, dimAOuter : i32, dimBOuter : i32, dimInner : i32 };
        ${Le.registerUniforms(We).declareVariables(...ze,he)}
        ${Rt}
        ${ud(l,se,me,Oe,s,t,ve[0],ve[1],ve[2],De)}
        ${I?Os(M,v,De,void 0,!l,J):Rs(M,v,De,void 0,!l,J,!1,void 0,o)}`};return{name:"Conv2DMatMul",shaderCache:{hint:`${t.cacheKey};${P};${I};${se};${me};${Oe};${V};${H};${J}`,inputDependencies:it},getRunData:()=>({outputs:[{dims:u?u(r):r,dataType:e[0].dataType}],dispatchGroup:{x:D[0],y:D[1],z:D[2]},programUniforms:Ee}),getShaderSource:ot}}}),dd,Ms,xn,pd,Ds,cd,fd,hd,eg=x(()=>{"use strict";Ce(),er(),Me(),X(),Wa(),Is(),dd=e=>{let t=1;for(let r=0;r<e.length;r++)t*=e[r];return t},Ms=e=>typeof e=="number"?[e,e,e]:e,xn=(e,t)=>t<=1?e:e+(e-1)*(t-1),pd=(e,t,r,i=1)=>{let a=xn(t,i);return Math.floor((e[0]*(r-1)-r+a)/2)},Ds=(e,t,r,i,a)=>{a==null&&(a=pd(e,t[0],i[0]));let n=[0,0,0,r];for(let s=0;s<3;s++)e[s]+2*a>=t[s]&&(n[s]=Math.trunc((e[s]-t[s]+2*a)/i[s]+1));return n},cd=(e,t,r,i,a,n,s,o,u,l)=>{let c,m,g,b;if(e==="VALID"&&(e=0),typeof e=="number"){c={top:e,bottom:e,left:e,right:e,front:e,back:e};let w=Ds([t,r,i,1],[o,u,l],1,[a,n,s],e);m=w[0],g=w[1],b=w[2]}else if(Array.isArray(e)){if(!e.every((I,R,T)=>I===T[0]))throw Error(`Unsupported padding parameter: ${e}`);c={top:e[0],bottom:e[1],left:e[2],right:e[3],front:e[4],back:e[5]};let w=Ds([t,r,i,1],[o,u,l],1,[a,n,s],e[0]);m=w[0],g=w[1],b=w[2]}else if(e==="SAME_UPPER"){m=Math.ceil(t/a),g=Math.ceil(r/n),b=Math.ceil(i/s);let w=(m-1)*a+o-t,I=(g-1)*n+u-r,R=(b-1)*s+l-i,T=Math.floor(w/2),v=w-T,M=Math.floor(I/2),D=I-M,P=Math.floor(R/2),V=R-P;c={top:M,bottom:D,left:P,right:V,front:T,back:v}}else throw Error(`Unknown padding parameter: ${e}`);return{padInfo:c,outDepth:m,outHeight:g,outWidth:b}},fd=(e,t,r,i,a,n=!1,s="channelsLast")=>{let o,u,l,c,m;if(s==="channelsLast")[o,u,l,c,m]=e;else if(s==="channelsFirst")[o,m,u,l,c]=e;else throw new Error(`Unknown dataFormat ${s}`);let[g,,b,w,I]=t,[R,T,v]=Ms(r),[M,D,P]=Ms(i),V=xn(b,M),H=xn(w,D),J=xn(I,P),{padInfo:se,outDepth:me,outHeight:Oe,outWidth:ve}=cd(a,u,l,c,R,T,v,V,H,J),Ee=n?g*m:g,it=[0,0,0,0,0];return s==="channelsFirst"?it=[o,Ee,me,Oe,ve]:s==="channelsLast"&&(it=[o,me,Oe,ve,Ee]),{batchSize:o,dataFormat:s,inDepth:u,inHeight:l,inWidth:c,inChannels:m,outDepth:me,outHeight:Oe,outWidth:ve,outChannels:Ee,padInfo:se,strideDepth:R,strideHeight:T,strideWidth:v,filterDepth:b,filterHeight:w,filterWidth:I,effectiveFilterDepth:V,effectiveFilterHeight:H,effectiveFilterWidth:J,dilationDepth:M,dilationHeight:D,dilationWidth:P,inShape:e,outShape:it,filterShape:t}},hd=(e,t,r,i,a,n)=>{let s=n==="channelsLast",o=s?e[0].dims[3]:e[0].dims[1],u=!1,l=[64,1,1],c={x:r.map((v,M)=>M)},m=[Math.ceil(dd(c.x.map(v=>r[v]))/l[0]),1,1];Ke("verbose",()=>`[conv3d_naive_webgpu] dispatch = ${m}`);let g=u?s&&o%4!==0?3:4:1,b=Z.size(r),w=[{type:12,data:b},{type:12,data:i},{type:12,data:a},{type:12,data:t.strides},{type:12,data:t.dilations}];qa(t,w),w.push(...$e(e[0].dims,e[1].dims));let I=["rank","rank"],R=e.length===3;R&&(w.push(...$e(e[2].dims)),I.push("rank")),w.push(...$e(r));let T=v=>{let M=[{name:"output_size",type:"u32"},{name:"filter_dims",type:"u32",length:i.length},{name:"pads",type:"u32",length:a.length},{name:"strides",type:"u32",length:t.strides.length},{name:"dilations",type:"u32",length:t.dilations.length}];Ga(t,M);let D=u?4:1,P=Ot(e[0].dataType),V=$("x",e[0].dataType,e[0].dims.length,g===3?1:g),H=$("W",e[1].dataType,e[1].dims.length,D),J=[V,H],se=k("result",e[0].dataType,r.length,D),me="";if(R){let Ee=$("bias",e[2].dataType,e[2].dims.length,D);J.push(Ee),me+=`
        fn getBiasByOutputCoords(coords : array<u32, 5>) -> ${u?`vec4<${P}>`:P} {
          return bias[${s?y("coords",4,5):y("coords",1,5)}${u?"/ 4":""}];
        }`}let Oe=rr(g,P),ve=Va(t,Oe,P);return`
            ${me}
            fn getX(d0 : u32, d1 : u32, d2 : u32, d3 : u32, d4 : u32) -> ${P} {
              let aIndices = array<u32, 5>(d0, d1, d2, d3, d4);
              return ${V.getByIndices("aIndices")};
            }
            fn getW(d0 : u32, d1 : u32, d2 : u32, d3 : u32, d4 : u32) -> ${P} {
              let aIndices = array<u32, 5>(d0, d1, d2, d3, d4);
              return ${H.getByIndices("aIndices")};
            }
          ${v.registerUniforms(M).declareVariables(...J,se)}
          ${v.mainStart()}
          ${v.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
              let coords = ${se.offsetToIndices("global_idx")};
              let batch = ${y("coords",0,V.rank)};
              let d2 = ${s?y("coords",V.rank-1,V.rank):y("coords",1,V.rank)};
              let xFRCCorner = vec3<u32>(${s?y("coords",1,V.rank):y("coords",2,V.rank)},
              ${s?y("coords",2,V.rank):y("coords",3,V.rank)},
              ${s?y("coords",3,V.rank):y("coords",4,V.rank)}) * uniforms.strides - uniforms.pads;
              let xFCorner = xFRCCorner.x;
              let xRCorner = xFRCCorner.y;
              let xCCorner = xFRCCorner.z;
              let xShapeY = ${s?y("uniforms.x_shape",1,V.rank):y("uniforms.x_shape",2,V.rank)};
              let xShapeZ = ${s?y("uniforms.x_shape",2,V.rank):y("uniforms.x_shape",3,V.rank)};
              let xShapeW = ${s?y("uniforms.x_shape",3,V.rank):y("uniforms.x_shape",4,V.rank)};
              let xShapeU = ${s?y("uniforms.x_shape",4,V.rank):y("uniforms.x_shape",1,V.rank)};
              let inputDepthNearestVec4 = (xShapeU / 4) * 4;
              let inputDepthVec4Remainder = xShapeU % 4;

              var value = ${P}(0);
              for (var wF = 0u; wF < uniforms.filter_dims[0]; wF++) {
                let xF = xFCorner + wF * uniforms.dilations[0];
                if (xF < 0 || xF >= xShapeY) {
                  continue;
                }

                for (var wR = 0u; wR < uniforms.filter_dims[1]; wR++) {
                  let xR = xRCorner + wR * uniforms.dilations[1];
                  if (xR < 0 || xR >= xShapeZ) {
                    continue;
                  }

                  for (var wC = 0u; wC < uniforms.filter_dims[2]; wC++) {
                    let xC = xCCorner + wC * uniforms.dilations[2];
                    if (xC < 0 || xC >= xShapeW) {
                      continue;
                    }

                    for (var d1 = 0u; d1 < inputDepthNearestVec4; d1 += 4) {
                      ${s?`let xValues = vec4<${P}>(
                               getX(batch, xF, xR, xC, d1),
                               getX(batch, xF, xR, xC, d1 + 1),
                               getX(batch, xF, xR, xC, d1 + 2),
                               getX(batch, xF, xR, xC, d1 + 3));
                            `:`let xValues = vec4<${P}>(
                               getX(batch, d1, xF, xR, xC),
                               getX(batch, d1 + 1, xF, xR, xC),
                               getX(batch, d1 + 2, xF, xR, xC),
                               getX(batch, d1 + 3, xF, xR, xC));
                            `}
                            let wValues = vec4<${P}>(
                              getW(d2, d1, wF, wR, wC),
                              getW(d2, d1 + 1, wF, wR, wC),
                              getW(d2, d1 + 2, wF, wR, wC),
                              getW(d2, d1 + 3, wF, wR, wC));
                      value += dot(xValues, wValues);
                    }
                    if (inputDepthVec4Remainder == 1) {
                        ${s?`value += getX(batch, xF, xR, xC, inputDepthNearestVec4)
                          * getW(d2, inputDepthNearestVec4, wF, wR, wC);`:`value += getX(batch, inputDepthNearestVec4, xF, xR, xC)
                          * getW(d2, inputDepthNearestVec4, wF, wR, wC);`}
                    } else if (inputDepthVec4Remainder == 2) {
                      ${s?`let xValues = vec2<${P}>(
                        getX(batch, xF, xR, xC, inputDepthNearestVec4),
                        getX(batch, xF, xR, xC, inputDepthNearestVec4 + 1));
                      `:`let xValues = vec2<${P}>(
                        getX(batch, inputDepthNearestVec4, xF, xR, xC),
                        getX(batch, inputDepthNearestVec4 + 1, xF, xR, xC));
                    `}
                    let wValues = vec2<${P}>(
                      getW(d2, inputDepthNearestVec4, wF, wR, wC),
                      getW(d2, inputDepthNearestVec4 + 1, wF, wR, wC));
                      value += dot(xValues, wValues);
                    } else if (inputDepthVec4Remainder == 3) {
                      ${s?`let xValues = vec3<${P}>(
                        getX(batch, xF, xR, xC, inputDepthNearestVec4),
                        getX(batch, xF, xR, xC, inputDepthNearestVec4 + 1),
                        getX(batch, xF, xR, xC, inputDepthNearestVec4 + 2));
                      `:`let xValues = vec3<${P}>(
                        getX(batch, inputDepthNearestVec4, xF, xR, xC),
                        getX(batch, inputDepthNearestVec4 + 1, xF, xR, xC),
                        getX(batch, inputDepthNearestVec4 + 2, xF, xR, xC));
                    `}
                    let wValues = vec3<${P}>(
                      getW(d2, inputDepthNearestVec4, wF, wR, wC),
                      getW(d2, inputDepthNearestVec4 + 1, wF, wR, wC),
                      getW(d2, inputDepthNearestVec4 + 2, wF, wR, wC));
                      value += dot(xValues, wValues);
                    }
                  }
                }
              }
              ${R?"value = value + getBiasByOutputCoords(coords)":""};
              ${ve}
              result[global_idx] = ${P}(value);
          }`};return{name:"Conv3DNaive",shaderCache:{hint:`${t.cacheKey};${s};${g};${R}`,inputDependencies:I},getRunData:()=>({outputs:[{dims:r,dataType:e[0].dataType}],dispatchGroup:{x:m[0],y:m[1],z:m[2]},programUniforms:w}),getShaderSource:T}}}),md,gd,tg=x(()=>{"use strict";Ce(),Me(),X(),Wa(),md=(e,t,r,i)=>{let a=e.length>2,n=a?"value += b[output_channel];":"",s=e[0].dims,o=e[1].dims,u=t.format==="NHWC",l=u?r[3]:r[1],c=l/t.group,m=u&&c>=4?_t(l):1,g=Z.size(r)/m,b=[{type:12,data:g},{type:12,data:t.dilations},{type:12,data:[t.strides[0],t.strides[1]]},{type:12,data:[t.pads[0],t.pads[1]]},{type:12,data:c}];qa(t,b),b.push(...$e(s,[o[0],o[1],o[2],o[3]/m]));let w=a?["rank","rank","rank"]:["rank","rank"];b.push(...$e([r[0],r[1],r[2],r[3]/m]));let I=R=>{let T=k("output",e[0].dataType,r.length,m),v=Ot(T.type.tensor),M=Va(t,T.type.value,v),D=$("x",e[0].dataType,s.length),P=$("w",e[1].dataType,o.length,m),V=[D,P];a&&V.push($("b",e[2].dataType,e[2].dims,m));let H=[{name:"output_size",type:"u32"},{name:"dilations",type:"u32",length:t.dilations.length},{name:"strides",type:"u32",length:2},{name:"pads",type:"u32",length:2},{name:"output_channels_per_group",type:"u32"}];Ga(t,H);let J=u?`
      for (var wHeight: u32 = 0u; wHeight < uniforms.w_shape[0]; wHeight++) {
        let xHeight = xRCCorner.x + wHeight * uniforms.dilations[0];

        if (xHeight < 0u || xHeight >= uniforms.x_shape[1]) {
          continue;
        }

        for (var wWidth: u32 = 0u; wWidth < uniforms.w_shape[1]; wWidth++) {
          let xWidth = xRCCorner.y + wWidth * uniforms.dilations[1];
          if (xWidth < 0u || xWidth >= uniforms.x_shape[2]) {
            continue;
          }

          for (var wInChannel: u32 = 0u; wInChannel < uniforms.w_shape[2]; wInChannel++) {
            let input_channel = in_channel_offset + wInChannel;
            let xVal = ${D.get("batch","xHeight","xWidth","input_channel")};
            let wVal = ${P.get("wHeight","wWidth","wInChannel","output_channel")};
            value += xVal * wVal;
          }
        }
      }
      `:`
      for (var wInChannel: u32 = 0u; wInChannel < uniforms.w_shape[1]; wInChannel++) {
        let input_channel = in_channel_offset + wInChannel;
        for (var wHeight: u32 = 0u; wHeight < uniforms.w_shape[2]; wHeight++) {
          let xHeight = xRCCorner.x + wHeight * uniforms.dilations[0];

          if (xHeight < 0u || xHeight >= uniforms.x_shape[2]) {
            continue;
          }

          for (var wWidth: u32 = 0u; wWidth < uniforms.w_shape[3]; wWidth++) {
            let xWidth = xRCCorner.y + wWidth * uniforms.dilations[1];
            if (xWidth < 0u || xWidth >= uniforms.x_shape[3]) {
              continue;
            }

            let xVal = ${D.get("batch","input_channel","xHeight","xWidth")};
            let wVal = ${P.get("output_channel","wInChannel","wHeight","wWidth")};
            value += xVal * wVal;
          }
        }
      }
      `;return`
  ${R.registerUniforms(H).declareVariables(...V,T)}

  ${R.mainStart()}
    ${R.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}

    let outputIndices = ${T.offsetToIndices("global_idx")};
    let batch: u32 = outputIndices[0];
    let output_channel: u32 = outputIndices[${u?3:1}];
    let xRCCorner: vec2<u32> = vec2<u32>(outputIndices[${u?1:2}], outputIndices[${u?2:3}]) * uniforms.strides - uniforms.pads;
    let group_id: u32 = output_channel * ${m} / uniforms.output_channels_per_group;
    var in_channel_offset = group_id * uniforms.w_shape[${u?2:1}];

    var value: ${T.type.value} = ${T.type.value}(0);
    ${J}
    ${n}
    ${M}
    ${T.setByOffset("global_idx","value")}
  }`};return{name:"GroupedConv",shaderCache:{hint:`${t.cacheKey}_${m}`,inputDependencies:w},getRunData:()=>({outputs:[{dims:i?i(r):r,dataType:e[0].dataType}],dispatchGroup:{x:Math.ceil(g/64)},programUniforms:b}),getShaderSource:I}},gd=(e,t,r,i)=>{let a=e.length>2,n=_t(r[3]),s=_t(r[2]),o=Z.size(r)/n/s,u=[e[0].dims[0],e[0].dims[1],e[0].dims[2],e[0].dims[3]/n],l=[e[1].dims[0],e[1].dims[1],e[1].dims[2],e[1].dims[3]/n],c=[r[0],r[1],r[2],r[3]/n],m=[{type:12,data:o},{type:6,data:[t.strides[0],t.strides[1]]},{type:6,data:[t.pads[0],t.pads[1]]}];qa(t,m),m.push(...$e(u,l,c));let g=(s-1)*t.strides[1]+l[1],b=w=>{let I=k("output",e[0].dataType,c.length,n),R=Ot(I.type.tensor),T=Va(t,I.type.value,R),v=$("x",e[0].dataType,u.length,n),M=$("w",e[1].dataType,l.length,n),D=[v,M];a&&D.push($("b",e[2].dataType,e[2].dims,n));let P=a?"value += b[output_channel];":"",V=[{name:"output_size",type:"u32"},{name:"strides",type:"i32",length:2},{name:"pads",type:"i32",length:2}];return Ga(t,V),`
  ${w.registerUniforms(V).declareVariables(...D,I)}
  ${w.mainStart()}
    ${w.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
    let width0 = uniforms.output_shape[3];
    let output_channel = global_idx % width0;
    var index1 = global_idx / width0;
    let width1 = uniforms.output_shape[2] / ${s}u;
    let col = (index1 % width1) * ${s}u;
    index1 = index1 / width1;
    let row = index1 % uniforms.output_shape[1];
    let batch = index1 / uniforms.output_shape[1];

    let x_corner = vec2<i32>(i32(row), i32(col)) * uniforms.strides - uniforms.pads;

    var x_vals: array<${v.type.value}, ${g}>;
    var values: array<${I.type.value}, ${s}>;
    let input_channel = output_channel;
    // Use constant instead of uniform can give better performance for w's height/width.
    for (var w_height: u32 = 0u; w_height < ${l[0]}; w_height++) {
      let x_height = x_corner.x + i32(w_height);
      if (x_height >= 0 && u32(x_height) < uniforms.x_shape[1]) {
        for (var i = 0; i < ${g}; i++) {
          let x_width = x_corner.y + i;
          if (x_width >= 0 && u32(x_width) < uniforms.x_shape[2]) {
            x_vals[i] = ${v.get("batch","u32(x_height)","u32(x_width)","input_channel")};
          } else {
            x_vals[i] = ${v.type.value}(0);
          }
        }
        for (var w_width: u32 = 0u; w_width < ${l[1]}; w_width++) {
          let w_val = ${M.get("w_height","w_width","0","output_channel")};
          for (var i = 0u; i < ${s}u; i++) {
            values[i] = fma(x_vals[i * u32(uniforms.strides[1]) + w_width], w_val, values[i]);
          }
        }
      }
    }

    for (var i = 0u; i < ${s}u; i++) {
      var value = values[i];
      ${P}
      ${T}
      ${I.set("batch","row","col + i","output_channel","value")};
    }
  }`};return{name:"GroupedConv-Vectorize",shaderCache:{hint:`${t.cacheKey};${n};${s};${g};${l[0]};${l[1]}`,inputDependencies:a?["rank","rank","type"]:["rank","rank"]},getRunData:()=>({outputs:[{dims:i?i(r):r,dataType:e[0].dataType}],dispatchGroup:{x:Math.ceil(o/64)},programUniforms:m}),getShaderSource:b}}}),yd,Qn,wd,Yn,Ps,Us,bd,_d,Ls,rg=x(()=>{"use strict";Me(),Jm(),eg(),Bs(),tg(),Wa(),Cs(),st(),yd=(e,t,r,i,a,n)=>{let s=e[0],o=e.slice(n?1:2,n?3:4),u=o.length,l=t[0],c=t.slice(2).map((g,b)=>g+(g-1)*(r[b]-1)),m=o.map((g,b)=>g+i[b]+i[b+u]).map((g,b)=>Math.floor((g-c[b]+a[b])/a[b]));return m.splice(0,0,s),m.splice(n?3:1,0,l),m},Qn=[2,3,1,0],wd=(e,t)=>{if(!e||e.length!==2&&e.length!==3)throw new Error("Conv requires 2 or 3 inputs");if(e[0].dims.length>5)throw new Error("greater than 5D is not supported");if(e[0].dims.length!==e[1].dims.length)throw new Error("filter does not have same dimension as input");let r=e[0].dims[t.format==="NHWC"?e[0].dims.length-1:1],i=e[1].dims[1]*t.group;if(r!==i)throw new Error("FILTER_IN_CHANNEL should be equal to DATA_CHANNEL");if(e.length===3&&(e[2].dims.length!==1||e[1].dims[0]!==e[2].dims[0]))throw new Error("invalid bias");let a=e[0].dims.length-2;if(t.dilations.length!==a)throw new Error(`dilations should be ${a}D`);if(t.strides.length!==a)throw new Error(`strides should be ${a}D`);if(t.pads.length!==a*2)throw new Error(`pads should be ${a*2}D`);if(t.kernelShape.length!==0&&t.kernelShape.length!==e[1].dims.length-2)throw new Error("invalid kernel shape")},Yn=(e,t)=>{let r=e.kernelShape.slice();r.length<t[1].dims.length-2&&r.push(...Array(t[1].dims.length-2-r.length).fill(0));for(let n=2;n<t[1].dims.length;++n)r[n-2]===0&&(r[n-2]=t[1].dims[n]);let i=e.pads.slice();Tr.adjustPadsBasedOnAutoPad(t[0].dims,e.strides,e.dilations,r,i,e.format==="NHWC",e.autoPad);let a=Object.assign({},e);return Object.assign(a,{kernelShape:r,pads:i}),a},Ps=e=>{let t=ks(e),r=e.format,i=["NOTSET","VALID","SAME_UPPER","SAME_LOWER"][e.auto_pad],a=e.dilations,n=e.group,s=e.kernel_shape,o=e.pads,u=e.strides,l=e.w_is_const();return{autoPad:i,format:r,dilations:a,group:n,kernelShape:s,pads:o,strides:u,wIsConst:l,...t,cacheKey:`${e.format};${t.activation};`}},Us=(e,t,r,i)=>{let a=r.format==="NHWC",n=yd(t[0].dims,t[1].dims,r.dilations,r.pads,r.strides,a);if(r.group!==1){let V=[t[0]];if(a){let H=e.kernelCustomData.wT??e.compute(Je(t[1],Qn),{inputs:[1],outputs:[r.wIsConst?-2:-1]})[0];r.wIsConst&&!e.kernelCustomData.wT&&(e.kernelCustomData.wT=H),V.push(H)}else V.push(t[1]);t.length===3&&V.push(t[2]),!e.adapterInfo.isArchitecture("ampere")&&a&&t[1].dims[0]===r.group&&t[1].dims[1]===1&&r.dilations[0]===1&&r.dilations[1]===1?e.compute(gd(V,r,n,i),{inputs:V}):e.compute(md(V,r,n,i),{inputs:V});return}let s=t.length===3,o=t[0].dims[a?1:2],u=t[0].dims[a?2:3],l=t[0].dims[a?3:1],c=t[1].dims[2],m=t[1].dims[3],g=n[a?1:2],b=n[a?2:3],w=n[a?3:1],I=a&&c===o&&m===u&&r.pads[0]===0&&r.pads[1]===0;if(I||c===1&&m===1&&r.dilations[0]===1&&r.dilations[1]===1&&r.strides[0]===1&&r.strides[1]===1&&r.pads[0]===0&&r.pads[1]===0){let V=n[0],H,J,se,me=[];if(a){let Ee=e.kernelCustomData.wT??e.compute(Je(t[1],Qn),{inputs:[1],outputs:[r.wIsConst?-2:-1]})[0];if(r.wIsConst&&!e.kernelCustomData.wT&&(e.kernelCustomData.wT=Ee),I){let it=o*u*l;H=t[0].reshape([1,V,it]),J=Ee.reshape([1,it,w]),se=[1,V,w]}else H=t[0].reshape([V,o*u,l]),J=Ee.reshape([1,l,w]),se=[V,g*b,w];me.push(H),me.push(J)}else H=t[0].reshape([V,l,o*u]),J=t[1].reshape([1,w,l]),se=[V,w,g*b],me.push(J),me.push(H);s&&me.push(t[2]);let Oe=se[2],ve=me[0].dims[me[0].dims.length-1];Oe<8&&ve<8?e.compute(As(me,r,n,se,a,i),{inputs:me}):e.compute(Xn(me,r,n,se,a,i),{inputs:me});return}let R=!0,T=e.kernelCustomData.wT??e.compute(Je(t[1],Qn),{inputs:[1],outputs:[r.wIsConst?-2:-1]})[0];r.wIsConst&&!e.kernelCustomData.wT&&(e.kernelCustomData.wT=T);let v=[t[0],T];s&&v.push(t[2]);let M=a?g*b:w,D=a?w:g*b,P=c*m*l;e.compute(ld(v,r,n,M,D,P,s,R,i),{inputs:v})},bd=(e,t)=>{let r=t.format==="NHWC",i=[e.inputs[0].reshape(r?[e.inputs[0].dims[0],1,e.inputs[0].dims[1],e.inputs[0].dims[2]]:[e.inputs[0].dims[0],e.inputs[0].dims[1],1,e.inputs[0].dims[2]]),e.inputs[1].reshape([e.inputs[1].dims[0],e.inputs[1].dims[1],1,e.inputs[1].dims[2]])];e.inputs.length===3&&i.push(e.inputs[2]);let a=[0,t.pads[0],0,t.pads[1]],n=[1].concat(t.strides),s=[1].concat(t.dilations),o=[1].concat(t.kernelShape),u=Yn({...t,pads:a,strides:n,dilations:s,kernelShape:o},i);Us(e,i,u,l=>r?[l[0],l[2],l[3]]:[l[0],l[1],l[3]])},_d=(e,t,r)=>{let i=r.format==="NHWC"?"channelsLast":"channelsFirst",a=Yn(r,t),n=r.autoPad==="NOTSET"?r.pads:r.autoPad,s=fd(t[0].dims,t[1].dims,r.strides,r.dilations,n,!1,i);e.compute(hd(t,a,s.outShape,[s.filterDepth,s.filterHeight,s.filterWidth],[s.padInfo.front,s.padInfo.top,s.padInfo.left],i))},Ls=(e,t)=>{if(wd(e.inputs,t),e.inputs[0].dims.length===3)bd(e,t);else if(e.inputs[0].dims.length===5)_d(e,e.inputs,t);else{let r=Yn(t,e.inputs);Us(e,e.inputs,r)}}}),vd,ig=x(()=>{"use strict";Ce(),er(),Me(),X(),vd=(e,t,r)=>{let i=e.length>2,a=t.outputShape,n=t.format==="NHWC",s=t.group,o=e[1].dims,u=o[2]/s,l=o[3],c=n?_t(u):1,m=n&&l===1&&u>=4,g=m?Math.floor(u/4)*4:Math.floor(u/c)*c,b=u-g,w=n?_t(l):1,I=n?l===1?c:w:1,R=Z.size(a)/w,T=[Math.ceil(R/64),1,1];Ke("verbose",()=>`[conv2d_backprop_webgpu] dispatch = ${T}`);let v=["rank","rank"],M=[t.strides[0],t.strides[1]],D=[t.kernelShape[n?1:2],t.kernelShape[n?2:3]],P=[t.dilations[0],t.dilations[1]],V=[D[0]+(t.dilations[0]<=1?0:(t.kernelShape[n?1:2]-1)*(t.dilations[0]-1)),D[1]+(t.dilations[1]<=1?0:(t.kernelShape[n?2:3]-1)*(t.dilations[1]-1))],H=[V[0]-1-Math.floor((t.pads[0]+t.pads[2])/2),V[1]-1-Math.floor((t.pads[1]+t.pads[3])/2)],J=[{type:12,data:R},{type:12,data:M},{type:12,data:D},{type:12,data:P},{type:12,data:V},{type:6,data:H},{type:12,data:g},{type:12,data:u},{type:12,data:l},...$e(e[0].dims,e[1].dims)];i&&(J.push(...$e(e[2].dims)),v.push("rank")),J.push(...$e(a));let se=me=>{let Oe=[{name:"output_size",type:"u32"},{name:"strides",type:"u32",length:M.length},{name:"filter_dims",type:"u32",length:D.length},{name:"dilations",type:"u32",length:D.length},{name:"effective_filter_dims",type:"u32",length:V.length},{name:"pads",type:"i32",length:H.length},{name:"input_channels_per_group_int",type:"u32"},{name:"input_channels_per_group",type:"u32"},{name:"output_channels_per_group",type:"u32"}],ve=Ot(e[0].dataType),Ee=n?1:2,it=n?2:3,ot=n?3:1,Le=$("W",e[1].dataType,e[1].dims.length,I),We=$("Dy",e[0].dataType,e[0].dims.length,c),at=[We,Le];i&&at.push($("bias",e[2].dataType,[a[ot]].length,w));let De=k("result",e[0].dataType,a.length,w),Rt=()=>{let ze="";if(m)c===4?ze+=`
        let xValue = ${We.getByOffset("x_offset")};
        let wValue = ${Le.getByOffset("w_offset")};
        dotProd = dotProd + dot(xValue, wValue);
        x_offset += 1u;
        w_offset += 1u;`:c===2?ze+=`
          dotProd = dotProd + dot(vec4<${ve}>(${We.getByOffset("x_offset")}, ${We.getByOffset("x_offset + 1u")}), vec4<${ve}>(${Le.getByOffset("w_offset")}, ${Le.getByOffset("w_offset + 1u")}));
          x_offset += 2u;
          w_offset += 2u;`:c===1&&(ze+=`
          dotProd = dotProd + dot(vec4<${ve}>(${We.getByOffset("x_offset")}, ${We.getByOffset("x_offset + 1u")}, ${We.getByOffset("x_offset + 2u")}, ${We.getByOffset("x_offset + 3u")}), vec4<${ve}>(${Le.getByOffset("w_offset")}, ${Le.getByOffset("w_offset + 1u")}, ${Le.getByOffset("w_offset + 2u")}, ${Le.getByOffset("w_offset + 3u")}));
          x_offset += 4u;
          w_offset += 4u;`);else if(ze+=`
                  let xValue = ${n?We.getByOffset(`${We.indicesToOffset(`${We.type.indices}(batch, idyR, idyC, inputChannel)`)} / ${c}`):We.get("batch","inputChannel","idyR","idyC")};
        `,c===1)ze+=`
          let w_offset = ${Le.indicesToOffset(`${Le.type.indices}(u32(wRPerm), u32(wCPerm), inputChannel, wOutChannel)`)};
          let wValue = ${Le.getByOffset(`w_offset / ${I}`)};
          dotProd = dotProd + xValue * wValue;`;else for(let he=0;he<c;he++)ze+=`
            let wValue${he} = ${Le.getByOffset(`${Le.indicesToOffset(`${Le.type.indices}(u32(wRPerm), u32(wCPerm), inputChannel + ${he}, wOutChannel)`)} / ${I}`)};
            dotProd = dotProd + xValue[${he}] * wValue${he};`;return ze},ie=()=>{if(b===0)return"";if(!m)throw new Error(`packInputAs4 ${m} is not true.`);let ze="";if(c===1){ze+="dotProd = dotProd";for(let he=0;he<b;he++)ze+=`
            + ${We.getByOffset(`x_offset + ${he}`)} * ${Le.getByOffset(`w_offset + ${he}`)}`;ze+=";"}else if(c===2){if(b!==2)throw new Error(`Invalid inputChannelsRemainder ${b}.`);ze+=`
          let xValue = ${We.getByOffset("x_offset")};
          let wValue = ${Le.getByOffset("w_offset")};
          dotProd = dotProd + dot(xValue, wValue);`}return ze},Ie=`
            let outputIndices = ${De.offsetToIndices(`global_idx * ${w}`)};
            let batch = ${De.indicesGet("outputIndices",0)};
            let d1 = ${De.indicesGet("outputIndices",ot)};
            let r = ${De.indicesGet("outputIndices",Ee)};
            let c = ${De.indicesGet("outputIndices",it)};
            let dyCorner = vec2<i32>(i32(r), i32(c)) - uniforms.pads;
            let dyRCorner = dyCorner.x;
            let dyCCorner = dyCorner.y;
            let groupId = d1 / uniforms.output_channels_per_group;
            let wOutChannel = d1 - groupId * uniforms.output_channels_per_group;
            // Convolve dy(?, ?, d2) with w(:, :, d1, d2) to compute dx(xR, xC, d1).
            // ? = to be determined. : = across all values in that axis.
            var dotProd = ${De.type.value}(0.0);
            var wR: u32 = 0;
            if (uniforms.dilations.x == 1) {
              // Minimum wR >= 0 that satisfies (dyRCorner + wR) % (uniforms.strides.x) == 0
              wR = u32(((dyRCorner + i32(uniforms.strides.x) - 1) / i32(uniforms.strides.x)) * i32(uniforms.strides.x) - dyRCorner);
            }
            for (; wR < uniforms.effective_filter_dims.x; wR = wR + 1) {
              if (wR % uniforms.dilations.x != 0) {
                continue;
              }
              let dyR = (${ve}(dyRCorner) + ${ve}(wR)) / ${ve}(uniforms.strides[0]);
              let wRPerm = uniforms.filter_dims.x - 1 - wR / uniforms.dilations.x;
              if (dyR < 0.0 || dyR >= ${ve}(uniforms.Dy_shape[${Ee}]) || fract(dyR) > 0.0 ||
                  wRPerm < 0) {
                continue;
              }
              let idyR: u32 = u32(dyR);
              var wC: u32 = 0;
              if (uniforms.dilations.y == 1) {
                // Minimum wC >= 0 that satisfies (dyCCorner + wC) % (uniforms.strides.y) == 0
                wC = u32(((dyCCorner + i32(uniforms.strides.y) - 1) / i32(uniforms.strides.y)) * i32(uniforms.strides.y) - dyCCorner);
              }
              for (; wC < uniforms.effective_filter_dims.y; wC = wC + 1) {
                if (wC % uniforms.dilations.y != 0) {
                  continue;
                }
                let dyC = (${ve}(dyCCorner) + ${ve}(wC)) / ${ve}(uniforms.strides.y);
                let wCPerm = uniforms.filter_dims.y - 1 - wC / uniforms.dilations.y;
                if (dyC < 0.0 || dyC >= ${ve}(uniforms.Dy_shape[${it}]) ||
                    fract(dyC) > 0.0 || wCPerm < 0) {
                  continue;
                }
                let idyC: u32 = u32(dyC);
                var inputChannel = groupId * uniforms.input_channels_per_group;
                ${m?`
                var x_offset = ${We.indicesToOffset(`${We.type.indices}(batch, idyR, idyC, inputChannel)`)} / ${c};
                var w_offset = ${Le.indicesToOffset(`${Le.type.indices}(wRPerm, wCPerm, inputChannel, wOutChannel)`)} / ${I};
                  `:""}
                for (var d2: u32 = 0; d2 < uniforms.input_channels_per_group_int; d2 = d2 + ${m?4:c}) {
                  ${Rt()}
                  inputChannel = inputChannel + ${m?4:c};
                }
                ${ie()}
                wC = wC + uniforms.strides.y - 1;
              }
              wR = wR + uniforms.strides[0] - 1;
            }
            let value = dotProd${i?` + bias[d1 / ${w}]`:""};
            ${De.setByOffset("global_idx","value")};
          `;return`
    ${me.registerUniforms(Oe).declareVariables(...at,De)}
      ${me.mainStart()}
      ${me.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")};
    ${Ie}}`};return{name:"ConvTranspose2D",shaderCache:{hint:`${t.cacheKey};${c}${I}${w}${m}${b}`,inputDependencies:v},getRunData:()=>({dispatchGroup:{x:T[0],y:T[1],z:T[2]},outputs:[{dims:r?r(a):a,dataType:e[0].dataType}],programUniforms:J}),getShaderSource:se}}}),$d,xd,Td,Ns,Ed,Sd,Fs,kd,Id,ag=x(()=>{"use strict";ig(),Wa(),st(),$d=(e,t,r,i,a,n)=>(e-1)*t+r+(i-1)*a+1-n,xd=(e,t,r,i,a)=>{let n=Math.floor(e/2);t==="SAME_UPPER"?(r[i]=n,r[a]=e-n):t==="SAME_LOWER"&&(r[i]=e-n,r[a]=n)},Td=(e,t,r,i,a,n,s,o,u,l)=>{let c=e.length-2,m=l.length===0;u.length<c&&u.push(...Array(c-u.length).fill(0));let g=e[0],b=t[o?3:1]*a;for(let w=0,I=e.length-c-(o?1:0);w<c;++w,++I){let R=e[I],T=m?R*s[w]:l[w],v=$d(R,s[w],n[w],t[I],r[w],T);xd(v,i,n,w,w+c),m&&l.push(s[w]*(R-1)+u[w]+(t[I]-1)*r[w]+1-n[w]-n[w+c])}l.splice(0,0,g),l.splice(o?3:1,0,b)},Ns=(e,t)=>{let r=e.kernelShape.slice();if(e.kernelShape.length===0||e.kernelShape.reduce((m,g)=>m*g,1)===0){r.length=0;for(let m=2;m<t[1].dims.length;++m)r.push(t[1].dims[m])}let i=e.format==="NHWC";r.splice(0,0,t[1].dims[0]),r.splice(i?3:1,0,t[1].dims[1]);let a=e.pads.slice(),n=e.outputShape.slice(),s=e.outputPadding.slice(),o=t[0].dims,u=e.dilations.slice();if(u.reduce((m,g)=>m+g,0)===0){let m=t[0].dims.length-2;u=new Array(m).fill(1)}let l=e.strides.slice();if(l.reduce((m,g)=>m+g,0)===0){let m=t[0].dims.length-2;l=new Array(m).fill(1)}Td(o,r,u,e.autoPad,e.group,a,l,i,s,n);let c=Object.assign({},e);return Object.assign(c,{kernelShape:r,pads:a,outputPadding:s,outputShape:n,dilations:u,strides:l}),c},Ed=e=>{let t=ks(e),r=e.format,i=["NOTSET","VALID","SAME_UPPER","SAME_LOWER"][typeof e.autoPad>"u"?0:e.autoPad],a=e.dilations,n=e.group??1,s=e.kernelShape,o=e.pads,u=e.strides,l=e.wIsConst(),c=e.outputPadding,m=e.outputShape;return{autoPad:i,format:r,dilations:a,group:n,kernelShape:s,outputPadding:c,outputShape:m,pads:o,strides:u,wIsConst:l,...t,cacheKey:`${e.format};${t.activation};`}},Sd=(e,t)=>{if(!e||e.length!==2&&e.length!==3)throw new Error("Conv requires 2 or 3 inputs");if(e[0].dims.length!==4&&e[0].dims.length!==3)throw new Error("currently only support 2-dimensional conv");if(e[0].dims.length!==e[1].dims.length)throw new Error("filter does not have same dimension as input");let r=e[0].dims[t.format==="NHWC"?e[0].dims.length-1:1],i=e[1].dims[0];if(r!==i)throw new Error("FILTER_IN_CHANNEL should be equal to DATA_CHANNEL");let a=e[1].dims[1]*t.group;if(e.length===3&&(e[2].dims.length!==1||e[2].dims[0]!==a))throw new Error("invalid bias");let n=e[0].dims.length-2;if(t.dilations.reduce((s,o)=>s+o,0)>0&&t.dilations.length!==n)throw new Error(`dilations should be ${n}D`);if(t.strides.reduce((s,o)=>s+o,0)>0&&t.strides.length!==n)throw new Error(`strides should be ${n}D`);if(t.pads.reduce((s,o)=>s+o,0)>0&&t.pads.length!==n*2)throw new Error(`pads should be ${n*2}D`);if(t.outputPadding.length!==n&&t.outputPadding.length!==0)throw new Error(`output_padding should be ${n}D`);if(t.kernelShape.reduce((s,o)=>s+o,0)>0&&t.kernelShape.length!==0&&t.kernelShape.length!==e[1].dims.length-2)throw new Error("invalid kernel shape");if(t.outputShape.length!==0&&t.outputShape.length!==e[0].dims.length-2)throw new Error("invalid output shape")},Fs=(e,t,r,i)=>{let a=e.kernelCustomData.wT??e.compute(Je(t[1],[2,3,0,1]),{inputs:[1],outputs:[r.wIsConst?-2:-1]})[0];r.wIsConst&&!e.kernelCustomData.wT&&(e.kernelCustomData.wT=a);let n=[t[0],a];t.length===3&&n.push(t[2]),e.compute(vd(n,r,i),{inputs:n})},kd=(e,t)=>{let r=t.format==="NHWC",i=[e.inputs[0].reshape(r?[e.inputs[0].dims[0],1,e.inputs[0].dims[1],e.inputs[0].dims[2]]:[e.inputs[0].dims[0],e.inputs[0].dims[1],1,e.inputs[0].dims[2]]),e.inputs[1].reshape([e.inputs[1].dims[0],e.inputs[1].dims[1],1,e.inputs[1].dims[2]])];e.inputs.length===3&&i.push(e.inputs[2]);let a=t.kernelShape;(a.length===0||a[0]===0)&&(a=[e.inputs[1].dims[2]]);let n=t.dilations;(n.length===0||n[0]===0)&&(n=[1]);let s=t.strides;(s.length===0||s[0]===0)&&(s=[1]);let o=t.pads;o.length===0&&(o=[0,0]),o=[0,o[0],0,o[1]],s=[1].concat(s),n=[1].concat(n),a=[1].concat(a);let u=t.outputPadding;u=[0].concat(u);let l=Ns({...t,pads:o,strides:s,dilations:n,kernelShape:a,outputPadding:u},i);Fs(e,i,l,c=>r?[c[0],c[2],c[3]]:[c[0],c[1],c[3]])},Id=(e,t)=>{if(Sd(e.inputs,t),e.inputs[0].dims.length===3)kd(e,t);else{let r=Ns(t,e.inputs);Fs(e,e.inputs,r)}}}),Ad,Cd,Od,ng=x(()=>{"use strict";Ce(),Me(),xt(),X(),Ad=(e,t,r,i)=>{let a=Z.size(t),n=t.length,s=$("input",e,n),o=k("output",e,n),u=r.dataType===6?r.getInt32Array()[0]:Number(r.getBigInt64Array()[0]),l=Z.normalizeAxis(u,n),c=m=>{let g=` i32(${s.indicesGet("inputIndices","uniforms.axis")}) `,b=y("uniforms.input_shape","uniforms.axis",n),w=i.reverse?g+(i.exclusive?" + 1":""):"0",I=i.reverse?b:g+(i.exclusive?"":" + 1");return`
                ${m.registerUniform("outputSize","u32").registerUniform("axis","u32").declareVariables(s,o)}
                ${m.mainStart()}
                  ${m.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}
                  var inputIndices = ${o.offsetToIndices("global_idx")};
                  var sum = ${o.type.value}(0);
                  let first : i32 = ${w};
                  let last : i32 = ${I};
                  for (var i : i32 = first; i < last; i++) {
                    ${s.indicesSet("inputIndices","uniforms.axis","u32(i)")};
                    sum = sum + ${s.getByIndices("inputIndices")};
                  }
                  ${o.setByOffset("global_idx","sum")};
                }`};return{name:"CumSum",shaderCache:{hint:i.cacheKey,inputDependencies:["rank"]},getRunData:()=>({outputs:[{dims:t,dataType:e}],dispatchGroup:{x:Math.ceil(a/64)},programUniforms:[{type:12,data:a},{type:12,data:l},...$e(t,t)]}),getShaderSource:c}},Cd=(e,t)=>{let r=e.inputs[0].dims,i=e.inputs[0].dataType,a=e.inputs[1];e.compute(Ad(i,r,a,t),{inputs:[0]})},Od=e=>{let t=e.exclusive===1,r=e.reverse===1;return He({exclusive:t,reverse:r})}}),zd,Rd,Bd,Md,Dd,sg=x(()=>{"use strict";Ce(),Me(),xt(),X(),zd=e=>{if(!e||e.length!==1)throw new Error("DepthToSpace requires 1 input.");if(e[0].dims.length!==4)throw new Error("DepthToSpace requires 4D input.")},Rd=(e,t,r,i)=>{let a=[];a.push(`fn perm(i: ${i.type.indices}) -> ${r.type.indices} {
    var a: ${r.type.indices};`);for(let n=0;n<t;++n)a.push(r.indicesSet("a",e[n],`i[${n}]`));return a.push("return a;}"),a.join(`
`)},Bd=(e,t)=>{let r,i,a,n,s,o,u=t.format==="NHWC",l=t.blocksize,c=t.mode==="DCR";u?([r,i,a,n]=e.dims,s=c?[r,i,a,l,l,n/l**2]:[r,i,a,n/l**2,l,l],o=c?[0,1,3,2,4,5]:[0,1,4,2,5,3]):([r,i,a,n]=[e.dims[0],e.dims[2],e.dims[3],e.dims[1]],s=c?[r,l,l,n/l**2,i,a]:[r,n/l**2,l,l,i,a],o=c?[0,3,4,1,5,2]:[0,1,4,2,5,3]);let m=e.reshape(s),g=m.dims.length,b=e.dataType,w=$("a",b,g),I=k("output",b,g),R=T=>`
  ${T.registerUniform("output_size","u32").declareVariables(w,I)}

  ${Rd(o,g,w,I)}

  ${T.mainStart()}
    ${T.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}

    let indices = ${I.offsetToIndices("global_idx")};
    let aIndices = perm(indices);

    ${I.setByOffset("global_idx",w.getByIndices("aIndices"))}
  }`;return{name:"DepthToSpace",shaderCache:{hint:`${e.dims};${t.blocksize};${t.mode}`,inputDependencies:["rank"]},getRunData:T=>{let v=u?[r,i*l,a*l,n/l**2]:[r,n/l**2,i*l,a*l],M=Z.size(v),D=m.dims,P=Z.sortBasedOnPerm(D,o);return{outputs:[{dims:v,dataType:T[0].dataType}],dispatchGroup:{x:Math.ceil(M/64)},programUniforms:[{type:12,data:M},...$e(D,P)]}},getShaderSource:R}},Md=(e,t)=>{zd(e.inputs),e.compute(Bd(e.inputs[0],t))},Dd=e=>He({blocksize:e.blocksize,mode:e.mode,format:e.format})}),Vi,Tn,Jn,Vs,wa,Pd,Ud,Ld,qs,Gs,Ws,Nd,Fd,js,Vd,qd,Gd,og=x(()=>{"use strict";Ce(),Me(),xt(),X(),Vi=256,Tn=512,Jn=2*Math.PI,Vs=e=>{let t=[],r=e;for(let i of[4,2,3,5])for(;r%i===0;)t.push(i),r/=i;return r===1?t:void 0},wa=e=>{let t=e.toPrecision(9);return/[.eE]/.test(t)?t:`${t}.0`},Pd=(e,t,r,i,a)=>{let n=r/e,s=Tn-i,o=l=>`smem[${s}u + base + ${l*t}u]`,u=`  for (var t = local_idx; t < ${n}u; t += ${Vi}u) {
`;u+=`    let twiddleIndex = t % ${t}u;
    let angleUnit = f32(twiddleIndex);
`,u+=`    var leg: array<vec2<f32>, 5>;
`;for(let l=0;l<e;l++){let c=`${i}u + t + ${l*n}u`;if(l===0)u+=`    leg[0] = smem[${c}];
`;else{let m=a*Jn*l/(e*t);u+=`    { let a = ${wa(m)} * angleUnit; leg[${l}] = cmul(smem[${c}], vec2<f32>(cos(a), sin(a))); }
`}}if(u+=`    let base = (t / ${t}u) * ${t*e}u + twiddleIndex;
`,e===2)u+=`    ${o(0)} = leg[0] + leg[1];
    ${o(1)} = leg[0] - leg[1];
`;else if(e===4){let l=a<0?"vec2<f32>(oddDiff.y, -oddDiff.x)":"vec2<f32>(-oddDiff.y, oddDiff.x)";u+=`    let evenSum = leg[0] + leg[2]; let evenDiff = leg[0] - leg[2];
`,u+=`    let oddSum = leg[1] + leg[3]; let oddDiff = leg[1] - leg[3];
`,u+=`    let oddRot = ${l};
`,u+=`    ${o(0)} = evenSum + oddSum;
    ${o(1)} = evenDiff + oddRot;
`,u+=`    ${o(2)} = evenSum - oddSum;
    ${o(3)} = evenDiff - oddRot;
`}else for(let l=0;l<e;l++){let c=["leg[0]"];for(let m=1;m<e;m++){let g=a*Jn*(m*l)/e,b=wa(Math.cos(g)),w=wa(Math.sin(g));c.push(`vec2<f32>(leg[${m}].x*${b} - leg[${m}].y*${w}, leg[${m}].x*${w} + leg[${m}].y*${b})`)}u+=`    ${o(l)} = ${c.join(" + ")};
`}return`${u}  }
  workgroupBarrier();
`},Ud=(e,t,r)=>{let i="",a=1,n=0;for(let s of e)i+=Pd(s,a,t,n,r),a*=s,n=Tn-n;return{code:i,resultOffset:n}},Ld=(e,t,r,i,a)=>{let n=e.dims,s=n.length,o=n[s-1],u=n[t],l=r&&i?(u-1)*2:u;a!==void 0&&(l=a);let c=r&&i?1:2,m=i&&!r?Math.floor(l/2)+1:l,g=n.slice();g[t]=m,g[s-1]=c;let b=1;for(let I=t+1;I<s-1;I++)b*=n[I];let w=Z.size(n)/o/u;return{dataType:e.dataType,outputDims:g,length:l,signalLength:u,inner:b,batch:w,inputComponents:o,outputComponents:c,outputLength:m,inverse:r,onesided:i}},qs=(e,t)=>[t,e.length,e.inputComponents,e.outputComponents,e.inverse,e.onesided].join(";"),Gs=e=>[{type:12,data:e.batch},{type:12,data:e.signalLength},{type:12,data:e.inner},{type:12,data:e.outputLength}],Ws=(e,t,r)=>e.registerUniform("batch","u32").registerUniform("signalLength","u32").registerUniform("inner","u32").registerUniform("outputLength","u32").declareVariables(t,r),Nd=e=>{let{dataType:t,length:r,inputComponents:i,outputComponents:a,inverse:n,onesided:s}=e,o=Mt(t),u=n?1:-1,l=n?1/r:1,c=Vs(r),m=g=>{let b=$("x",t,[1]),w=k("y",t,[1]),I=P=>{let V=`inBase + (${P}) * uniforms.inner * ${i}u`,H=`f32(${b.getByOffset(V)})`,J=i===2?`f32(${b.getByOffset(`${V} + 1u`)})`:"0.0";return`vec2<f32>(${H}, ${J})`},R;if(n&&s){let P=Math.floor(r/2)+1,V=r%2===0?`select(provided, provided - 1u, provided == ${P}u)`:"provided";R=`
    let provided = min(uniforms.signalLength, ${P}u);
    for (var i = local_idx; i < ${r}u; i += ${Vi}u) {
      if (i < provided) { smem[i] = ${I("i")}; } else { smem[i] = vec2<f32>(0.0); }
    }
    workgroupBarrier();
    for (var k = local_idx + 1u; k < ${V}; k += ${Vi}u) {
      let h = smem[k];
      smem[${r}u - k] = vec2<f32>(h.x, -h.y);
    }
    workgroupBarrier();`}else R=`
    let loadCount = min(uniforms.signalLength, ${r}u);
    for (var i = local_idx; i < ${r}u; i += ${Vi}u) {
      if (i < loadCount) { smem[i] = ${I("i")}; } else { smem[i] = vec2<f32>(0.0); }
    }
    workgroupBarrier();`;let{code:T,resultOffset:v}=Ud(c,r,u),M=l===1?`smem[${v}u + i]`:`smem[${v}u + i] * ${wa(l)}`,D=a===2?w.setByOffset("off + 1u",`${o}(v.y)`):"";return`
  ${Ws(g,b,w)}
  var<workgroup> smem: array<vec2<f32>, ${2*Tn}>;
  fn cmul(a: vec2<f32>, b: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
  }
  ${g.mainStart(Vi)}
    let row = workgroup_index;
    if (row >= uniforms.batch) { return; }
    let outer = row / uniforms.inner;
    let within = row % uniforms.inner;
    let inBase = (outer * uniforms.signalLength * uniforms.inner + within) * ${i}u;
    let outBase = (outer * uniforms.outputLength * uniforms.inner + within) * ${a}u;
    ${R}
${T}    for (var i = local_idx; i < uniforms.outputLength; i += ${Vi}u) {
      let v = ${M};
      let off = outBase + i * uniforms.inner * ${a}u;
      ${w.setByOffset("off",`${o}(v.x)`)}
      ${D}
    }
  }`};return{name:"DFT",shaderCache:{hint:qs(e,"fft"),inputDependencies:["type"]},getShaderSource:m,getRunData:()=>({outputs:[{dims:e.outputDims,dataType:t}],programUniforms:Gs(e),dispatchGroup:{x:e.batch}})}},Fd=e=>{let{dataType:t,length:r,inputComponents:i,outputComponents:a,inverse:n,onesided:s}=e,o=Mt(t),u=n?1:-1,l=n?1/r:1,c=m=>{let g=$("x",t,[1]),b=k("y",t,[1]),w=M=>{let D=`inBase + (${M}) * uniforms.inner * ${i}u`,P=`f32(${g.getByOffset(D)})`,V=i===2?`f32(${g.getByOffset(`${D} + 1u`)})`:"0.0";return`vec2<f32>(${P}, ${V})`},I=n&&s?`fn spectrum(inBase: u32, k: u32) -> vec2<f32> {
    let provided = min(uniforms.signalLength, ${Math.floor(r/2)+1}u);
    if (k < provided) { return ${w("k")}; }
    let m = ${r}u - k;
    if (m < provided) {
      let h = ${w("m")};
      return vec2<f32>(h.x, -h.y);
    }
    return vec2<f32>(0.0, 0.0);
  }`:`fn spectrum(inBase: u32, n: u32) -> vec2<f32> {
    if (n < uniforms.signalLength) { return ${w("n")}; }
    return vec2<f32>(0.0, 0.0);
  }`,R=`
      let angle = ${wa(u*Jn)} * f32(knMod) / ${wa(r)};
      acc += cmul(spectrum(inBase, n), vec2<f32>(cos(angle), sin(angle)));
      knMod += k;
      if (knMod >= ${r}u) { knMod -= ${r}u; }`,T=a===2?b.setByOffset("off + 1u",`${o}(v.y)`):"",v=l===1?"acc":`acc * ${wa(l)}`;return`
  ${Ws(m,g,b)}
  fn cmul(a: vec2<f32>, b: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
  }
  ${I}
  ${m.mainStart(Vi)}
    let row = workgroup_index;
    if (row >= uniforms.batch) { return; }
    let outer = row / uniforms.inner;
    let within = row % uniforms.inner;
    let inBase = (outer * uniforms.signalLength * uniforms.inner + within) * ${i}u;
    let outBase = (outer * uniforms.outputLength * uniforms.inner + within) * ${a}u;
    for (var k = local_idx; k < uniforms.outputLength; k += ${Vi}u) {
      var acc = vec2<f32>(0.0, 0.0);
      var knMod = 0u;
      for (var n = 0u; n < ${r}u; n++) {${R}
      }
      let v = ${v};
      let off = outBase + k * uniforms.inner * ${a}u;
      ${b.setByOffset("off",`${o}(v.x)`)}
      ${T}
    }
  }`};return{name:"DFT",shaderCache:{hint:qs(e,"direct"),inputDependencies:["type"]},getShaderSource:c,getRunData:()=>({outputs:[{dims:e.outputDims,dataType:t}],programUniforms:Gs(e),dispatchGroup:{x:e.batch}})}},js=e=>{if(!e||e.dataType===0)return;if(Z.size(e.dims)!==1)throw new Error("DFT optional scalar inputs must have exactly 1 element.");if(e.dataType===6)return e.getInt32Array()[0];let t=Number(e.getBigInt64Array()[0]);if(!Number.isSafeInteger(t))throw new Error("DFT optional scalar inputs are out of JavaScript safe integer range.");return t},Vd=e=>{if(!e||e.length<1)throw new Error("DFT requires at least 1 input.");let t=e[0].dims;if(t.length<2)throw new Error("DFT input must have at least 2 dimensions.");let r=t[t.length-1];if(r!==1&&r!==2)throw new Error("DFT input's innermost dimension must be 1 (real) or 2 (complex).")},qd=(e,t)=>{Vd(e.inputs);let r=e.inputs[0],i=r.dims.length,a=t.inverse!==0,n=t.onesided!==0,s=js(e.inputs[1]);if(s!==void 0&&s<=0)throw new Error("dft_length must be greater than zero.");let o=Z.normalizeAxis(js(e.inputs[2])??t.axis,i);if(o===i-1)throw new Error("DFT axis must refer to a signal dimension, not the innermost (real/imaginary) dimension.");if(a&&n&&r.dims[i-1]!==2)throw new Error("Inverse one-sided DFT (IRFFT) requires complex-valued input (innermost dimension 2).");let u=Ld(r,o,a,n,s);if(u.length<=0)throw new Error(`Invalid DFT length: ${u.length}`);let l=u.length<=Tn&&Vs(u.length)!==void 0?Nd(u):Fd(u);e.compute(l,{inputs:[0]})},Gd=e=>He({axis:e.axis??1,inverse:e.inverse??0,onesided:e.onesided??0})}),es,En,Hs,Wd,jd,Hd,Kd,Ks,Zd,Xd,Qd,ug=x(()=>{"use strict";Ce(),Me(),xt(),X(),es="[a-zA-Z]|\\.\\.\\.",En="("+es+")+",Hs="^"+En+"$",Wd="("+En+",)*"+En,jd="^"+Wd+"$",Hd=class{constructor(e=-1){this.symbolToIndices=new Map,this.inputIndex=e}addSymbol(e,t){let r=this.symbolToIndices.get(e);r===void 0?r=[t]:r.push(t),this.symbolToIndices.set(e,r)}},Kd=class{constructor(e,t){var a;this.equation=t,this.hasEllipsis=!1,this.symbolToInfo=new Map,this.lhs=new Array,this.outputDims=[];let[r,i]=t.includes("->")?t.split("->",2):[t,""];if(!r.match(RegExp(jd)))throw new Error("Invalid LHS term");if(r.split(",").forEach((n,s)=>{let o=e[s].dims.slice();if(!n.match(RegExp(Hs)))throw new Error("Invalid LHS term");let u=this.processTerm(n,!0,o,s);this.lhs.push(u)}),i==="")i+=[...this.symbolToInfo.entries()].filter(([n,s])=>s.count===1||n==="...").map(([n])=>n).join("");else if(!i.match(RegExp(En)))throw new Error("Invalid RHS");(a=i.match(RegExp(es,"g")))==null||a.forEach(n=>{if(n==="...")this.outputDims=this.outputDims.concat(this.ellipsisDims);else{let s=this.symbolToInfo.get(n);if(s===void 0)throw new Error("Invalid RHS symbol");this.outputDims.push(s.dimValue)}}),this.rhs=this.processTerm(i,!1,this.outputDims)}addSymbol(e,t,r){let i=this.symbolToInfo.get(e);if(i!==void 0){if(i.dimValue!==t&&i.count!==1)throw new Error("Dimension mismatch");i.count++,i.inputIndices.push(r)}else i={count:1,dimValue:t,inputIndices:[r]};this.symbolToInfo.set(e,i)}processTerm(e,t,r,i=-1){let a=r.length,n=!1,s=[],o=0;if(!e.match(RegExp(Hs))&&!t&&e!=="")throw new Error("Invalid LHS term");let u=e.match(RegExp(es,"g")),l=new Hd(i);return u==null||u.forEach((c,m)=>{if(c==="..."){if(n)throw new Error("Only one ellipsis is allowed per input term");n=!0;let g=a-u.length+1;if(g<0)throw new Error("Ellipsis out of bounds");if(s=r.slice(o,o+g),this.hasEllipsis){if(this.ellipsisDims.length!==s.length||this.ellipsisDims.toString()!==s.toString())throw new Error("Ellipsis dimensions mismatch")}else if(t)this.hasEllipsis=!0,this.ellipsisDims=s;else throw new Error("Ellipsis must be specified in the LHS");for(let b=0;b<s.length;b++){let w=String.fromCharCode(48+b);l.addSymbol(w,m+b),this.addSymbol(w,r[o++],i)}}else l.addSymbol(c,m+(this.hasEllipsis?this.ellipsisDims.length-1:0)),this.addSymbol(c,r[o++],i)}),l}},Ks=e=>e+"_max",Zd=(e,t,r,i)=>{let a=e.map(l=>l.length).map((l,c)=>$(`input${c}`,t,l)),n=Z.size(i),s=k("output",t,i.length),o=[...r.symbolToInfo.keys()].filter(l=>!r.rhs.symbolToIndices.has(l)),u=l=>{let c=[],m="var prod = 1.0;",g="var sum = 0.0;",b="sum += prod;",w=[],I=[],R=[],T=[],v=r.symbolToInfo.size===r.rhs.symbolToIndices.size;r.symbolToInfo.forEach((D,P)=>{var V;if(r.rhs.symbolToIndices.has(P)){let H=(V=r.rhs.symbolToIndices.get(P))==null?void 0:V[0];H!==void 0&&r.lhs.forEach((J,se)=>{if(D.inputIndices.includes(se)){let me=J.symbolToIndices.get(P);if(me===void 0)throw new Error("Invalid symbol error");me.forEach(Oe=>{c.push(`${a[se].indicesSet(`input${se}Indices`,Oe,s.indicesGet("outputIndices",H))}`)})}})}else r.lhs.forEach((H,J)=>{if(D.inputIndices.includes(J)){let se=H.symbolToIndices.get(P);if(se===void 0)throw new Error("Invalid symbol error");se.forEach(me=>{w.push(`${a[J].indicesSet(`input${J}Indices`,me,`${P}`)}`)}),T.push(`prod *= ${a[J].getByIndices(`input${J}Indices`)};`)}}),I.push(`for(var ${P}: u32 = 0; ${P} < uniforms.${Ks(P)}; ${P}++) {`),R.push("}")});let M=v?[...c,`let sum = ${a.map((D,P)=>D.getByIndices(`input${P}Indices`)).join(" * ")};`]:[...c,g,...I,...w,m,...T,b,...R];return`
            ${l.registerUniforms(o.map(D=>({name:`${Ks(D)}`,type:"u32"}))).registerUniform("outputSize","u32").declareVariables(...a,s)}

            ${l.mainStart()}
            ${l.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}
            var outputIndices = ${s.offsetToIndices("global_idx")};
            ${a.map((D,P)=>`var input${P}Indices: ${a[P].type.indices};`).join(`
`)}
            ${M.join(`
`)};
            ${s.setByOffset("global_idx","sum")};
          }`};return{name:"Einsum",shaderCache:{hint:r.equation,inputDependencies:e.map(()=>"rank")},getRunData:()=>{let l=o.filter(m=>r.symbolToInfo.has(m)).map(m=>{var g;return{type:12,data:((g=r.symbolToInfo.get(m))==null?void 0:g.dimValue)||0}});l.push({type:12,data:n});let c=e.map((m,g)=>[...$e(m)]).reduce((m,g)=>m.concat(g),l);return c.push(...$e(i)),{outputs:[{dims:i,dataType:t}],dispatchGroup:{x:Math.ceil(n/64)},programUniforms:c}},getShaderSource:u}},Xd=(e,t)=>{let r=new Kd(e.inputs,t.equation),i=r.outputDims,a=e.inputs.map((n,s)=>n.dims);e.compute(Zd(a,e.inputs[0].dataType,r,i))},Qd=e=>{let t=e.equation.replace(/\s+/g,"");return He({equation:t})}}),Yd,Zs,Jd,ep,tp,lg=x(()=>{"use strict";Ce(),Me(),X(),Yd=e=>{if(!e||e.length!==2)throw new Error("Expand requires 2 input.");let t=e[0].dims,r=Array.from(e[1].getBigInt64Array(),Number),i=r.length<t.length?0:r.length-t.length,a=t.length<r.length?0:t.length-r.length;for(;i<r.length&&a<t.length;++i,++a)if(r[i]!==t[a]&&r[i]!==1&&t[a]!==1)throw new Error("Expand requires shape to be broadcastable to input")},Zs=(e,t)=>{let r=e.length-t.length,i=[];for(let a=0;a<r;++a)i.push(e[a]);for(let a=0;a<t.length;++a)i.push(t[a]===1?e[a+r]:t[a]);return i},Jd=(e,t)=>e.length>t.length?Zs(e,t):Zs(t,e),ep=e=>{let t=e[0].dims,r=Array.from(e[1].getBigInt64Array(),Number),i=Jd(t,r),a=e[0].dataType,n=a===9||Z.size(t)===1,s=a===9||t.length>0&&t[t.length-1]%4===0?4:1,o=n||i.length>0&&i[i.length-1]%4===0?4:1,u=Math.ceil(Z.size(i)/o),l=m=>{let g=$("input",a,t.length,s),b=k("output",a,i.length,o),w;if(a===9){let I=(R,T,v="")=>`
          let outputIndices${T} = ${b.offsetToIndices(`outputOffset + ${T}u`)};
          let offset${T} = ${g.broadcastedIndicesToOffset(`outputIndices${T}`,b)};
          let index${T} = offset${T} / 4u;
          let component${T} = offset${T} % 4u;
          ${R}[${T}] = ${v}(${g.getByOffset(`index${T}`)}[component${T}]);
        `;w=`
        let outputOffset = global_idx * ${o};
        var data = vec4<u32>(0);
        ${I("data",0,"u32")}
        ${I("data",1,"u32")}
        ${I("data",2,"u32")}
        ${I("data",3,"u32")}
        ${b.setByOffset("global_idx","data")}
      }`}else w=`
        let outputIndices = ${b.offsetToIndices(`global_idx * ${o}`)};
        let inputOffset = ${g.broadcastedIndicesToOffset("outputIndices",b)};
        let data = ${b.type.value}(${g.getByOffset(`inputOffset / ${s}`)});
        ${b.setByOffset("global_idx","data")}
      }`;return`
    ${m.registerUniform("vec_size","u32").declareVariables(g,b)}
    ${m.mainStart()}
    ${m.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.vec_size")}
    ${w}`},c=[{type:12,data:u},...$e(t,i)];return{name:"Expand",shaderCache:{hint:`${i.length};${s}${o}`,inputDependencies:["rank"]},getShaderSource:l,getRunData:()=>({outputs:[{dims:i,dataType:e[0].dataType}],dispatchGroup:{x:Math.ceil(u/64)},programUniforms:c})}},tp=e=>{Yd(e.inputs),e.compute(ep(e.inputs),{inputs:[0]})}}),rp,ip,dg=x(()=>{"use strict";Ce(),Me(),X(),Ss(),rp=e=>{let t=e[0].dataType,r=Z.size(e[0].dims),i=Z.size(e[1].dims),a=i%4===0,n=s=>{let o=$("x",t,[1],4),u=$("bias",t,[1],4),l=k("y",t,[1],4),c=[{name:"output_vec_size",type:"u32"},{name:"bias_size",type:"u32"}],m=b=>`
      let bias${b}_offset: u32 = (global_idx * 4 + ${b}) % uniforms.bias_size;
      let bias${b} = ${u.getByOffset(`bias${b}_offset / 4`)}[bias${b}_offset % 4];`,g=a?`
      let bias = ${u.getByOffset("global_idx % (uniforms.bias_size / 4)")};`:`${m(0)}${m(1)}${m(2)}${m(3)}
      let bias = ${o.type.value}(bias0, bias1, bias2, bias3);`;return`${s.registerUniforms(c).declareVariables(o,u,l)}

    ${Ts(Mt(t))}

    ${s.mainStart(Vr)}
      ${s.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_vec_size")}

      let x = ${o.getByOffset("global_idx")};
      ${g}
      let x_in = x + bias;
      ${l.setByOffset("global_idx",Es("x_in"))}
    }`};return{name:"FastGeluWithBias",shaderCache:{hint:`${a}`,inputDependencies:["type","type"]},getShaderSource:n,getRunData:s=>({outputs:[{dims:s[0].dims,dataType:s[0].dataType}],programUniforms:[{type:12,data:Math.ceil(r/4)},{type:12,data:i}],dispatchGroup:{x:Math.ceil(r/Vr/4)}})}},ip=e=>{e.inputs.length<2||Z.size(e.inputs[1].dims)===0?Ol(e):e.compute(rp(e.inputs))}}),ap,np,sp,op,pg=x(()=>{"use strict";Ce(),Me(),xt(),X(),ap=e=>{if(!e||e.length!==2)throw new Error("Gather requires 2 inputs.")},np=(e,t)=>{let r=e[0].dims,i=e[1].dims,a=r.length,n=Z.normalizeAxis(t.axis,a),s=r.slice(0);s.splice(n,1,...i);let o=r[n],u=e[0].dataType===9?4:1,l=Math.ceil(Z.size(s)/u),c=[{type:12,data:l},{type:6,data:o},{type:12,data:n},...$e(e[0].dims,e[1].dims,s)],m=g=>{let b=$("data",e[0].dataType,e[0].dims.length,u),w=$("inputIndices",e[1].dataType,e[1].dims.length),I=k("output",e[0].dataType,s.length,u),R=v=>{let M=i.length,D=`var indicesIndices${v}  = ${w.type.indices}(0);`;for(let P=0;P<M;P++)D+=`${M>1?`indicesIndices${v}[${P}]`:`indicesIndices${v}`} = ${s.length>1?`outputIndices${v}[uniforms.axis + ${P}]`:`outputIndices${v}`};`;D+=`
          var idx${v} = ${w.getByIndices(`indicesIndices${v}`)};
          if (idx${v} < 0) {
            idx${v} = idx${v} + uniforms.axisDimLimit;
          }
          var dataIndices${v} : ${b.type.indices};
        `;for(let P=0,V=0;P<a;P++)P===n?(D+=`${a>1?`dataIndices${v}[${P}]`:`dataIndices${v}`} = u32(idx${v});`,V+=M):(D+=`${a>1?`dataIndices${v}[${P}]`:`dataIndices${v}`} = ${s.length>1?`outputIndices${v}[${V}]`:`outputIndices${v}`};`,V++);return D},T;if(e[0].dataType===9){let v=(M,D,P="")=>`
          let outputIndices${D} = ${I.offsetToIndices(`outputOffset + ${D}u`)};
          ${R(D)};
          let offset${D} = ${b.indicesToOffset(`dataIndices${D}`)};
          let index${D} = offset${D} / 4u;
          let component${D} = offset${D} % 4u;
          ${M}[${D}] = ${P}(${b.getByOffset(`index${D}`)}[component${D}]);
        `;T=`
        let outputOffset = global_idx * ${u};
        var value = vec4<u32>(0);
        ${v("value",0,"u32")}
        ${v("value",1,"u32")}
        ${v("value",2,"u32")}
        ${v("value",3,"u32")}
        ${I.setByOffset("global_idx","value")}
      `}else T=`
      let outputIndices = ${I.offsetToIndices("global_idx")};
      ${R("")};
      let value = ${b.getByIndices("dataIndices")};
      ${I.setByOffset("global_idx","value")};
      `;return`
      ${g.registerUniform("outputSize","u32").registerUniform("axisDimLimit","i32").registerUniform("axis","u32").declareVariables(b,w,I)}
      ${g.mainStart()}
        ${g.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}
        ${T}
      }`};return{name:"Gather",shaderCache:{hint:t.cacheKey,inputDependencies:["rank","rank"]},getRunData:()=>({outputs:[{dims:s,dataType:e[0].dataType}],dispatchGroup:{x:Math.ceil(l/64)},programUniforms:c}),getShaderSource:m}},sp=e=>He({axis:e.axis}),op=(e,t)=>{let r=e.inputs;ap(r),e.compute(np(e.inputs,t))}}),up,lp,dp,cg=x(()=>{"use strict";Ce(),Me(),X(),up=(e,t,r,i,a,n,s,o,u)=>{let l=[{type:12,data:n},{type:12,data:i},{type:12,data:a},{type:12,data:r},{type:12,data:s},{type:12,data:o},{type:12,data:u}],c=[n];l.push(...$e(t.dims,c));let m=g=>{let b=$("indices_data",t.dataType,t.dims.length),w=k("input_slice_offsets_data",12,1,1),I=[b,w],R=[{name:"output_size",type:"u32"},{name:"batch_dims",type:"u32"},{name:"input_dims",type:"u32",length:a.length},{name:"sizes_from_slice_dims_data",type:"u32",length:r.length},{name:"num_slices_per_batch",type:"u32"},{name:"input_batch_stride",type:"u32"},{name:"num_slice_dims",type:"u32"}];return`
  ${g.registerUniforms(R).declareVariables(...I)}
  ${g.mainStart()}
    ${g.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
    let batch_idx = global_idx / uniforms.num_slices_per_batch;
    let base_offset = batch_idx * uniforms.input_batch_stride;

    let slice_indices_base_offset = global_idx * uniforms.num_slice_dims;
    var relative_slice_offset = 0;
    for (var dim_idx = 0u; dim_idx < uniforms.num_slice_dims; dim_idx ++) {
      var index = i32(indices_data[dim_idx + slice_indices_base_offset].x);
      let input_dim_idx = uniforms.batch_dims + dim_idx;
      if (index < 0) {
        ${a.length===1?"index += i32(uniforms.input_dims);":"index += i32(uniforms.input_dims[input_dim_idx]);"}
      }
      ${r.length===1?"relative_slice_offset += index * i32(uniforms.sizes_from_slice_dims_data);":"relative_slice_offset += index * i32(uniforms.sizes_from_slice_dims_data[dim_idx]);"}
    }

    input_slice_offsets_data[global_idx] =  base_offset + u32(relative_slice_offset);
  }`};return e.compute({name:"computeSliceOffsets",shaderCache:{hint:`${a.length}_${r.length}`,inputDependencies:["rank"]},getRunData:()=>({outputs:[{dims:c,dataType:e.inputs[1].dataType}],dispatchGroup:{x:Math.ceil(n/64)},programUniforms:l}),getShaderSource:m},{inputs:[t],outputs:[-1]})[0]},lp=(e,t)=>{let r=e.inputs,i=r[0].dims,a=r[0].dataType,n=r[1].dims,s=n[n.length-1],o=Z.sizeToDimension(n,n.length-1),u=Z.sizeFromDimension(i,t.batchDims+s),l=Z.sizeToDimension(i,t.batchDims),c=Z.sizeFromDimension(i,t.batchDims),m=o/l,g=new Array(s),b=u;for(let D=0;D<s;++D)g[s-1-D]=b,b*=i[t.batchDims+s-1-D];let w=up(e,r[1],g,t.batchDims,i,o,m,c,s),I=t.batchDims+s;if(I>i.length)throw new Error("last dimension of indices must not be larger than rank of input tensor");let R=n.slice(0,-1).concat(i.slice(I)),T=Z.size(R),v=[{type:12,data:T},{type:12,data:u},...$e(r[0].dims,w.dims,R)],M=D=>{let P=$("data",r[0].dataType,r[0].dims.length),V=$("slice_offsets",12,w.dims.length),H=k("output",r[0].dataType,R.length);return`
          ${D.registerUniform("output_size","u32").registerUniform("slice_size","u32").declareVariables(P,V,H)}
            ${D.mainStart()}
            ${D.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
          let slice_offset = slice_offsets[global_idx / uniforms.slice_size];
          output[global_idx] = data[u32(slice_offset) + global_idx % uniforms.slice_size];
        }`};e.compute({name:"GatherND",shaderCache:{hint:t.cacheKey,inputDependencies:["rank","rank"]},getRunData:()=>({outputs:[{dims:R,dataType:a}],dispatchGroup:{x:Math.ceil(T/64)},programUniforms:v}),getShaderSource:M},{inputs:[r[0],w]})},dp=e=>({batchDims:e.batch_dims,cacheKey:""})}),pp,cp,fp,hp,fg=x(()=>{"use strict";Ce(),Me(),xt(),X(),pp=(e,t)=>{if(e.length<3||e.length>4)throw new Error("GatherBlockQuantized requires 3 or 4 inputs.");let r=Z.normalizeAxis(t.quantizeAxis,e[0].dims.length),i=t.blockSize,a=e[0],n=e[2],s=e.length===4?e[3]:void 0;if(n.dims.length!==a.dims.length||!a.dims.map((o,u)=>u===r?Math.ceil(o/i)===n.dims[u]:o===n.dims[u]).reduce((o,u)=>o&&u,!0))throw new Error("Scales must have the same rank as the input tensor and the dims should match except on gatherAxis.");if(s){if(s.dataType!==a.dataType)throw new Error("Zero point must have the same data type as the input tensor.");if(s.dims.length!==n.dims.length||!s.dims.map((o,u)=>o===n.dims[u]).reduce((o,u)=>o&&u,!0))throw new Error("Zero point must have the same rank as the input tensor and the dims should match except on quantizeAxis.")}},cp=(e,t)=>{let r=e[0].dims,i=e[1].dims,a=r.length,n=Z.normalizeAxis(t.gatherAxis,a),s=Z.normalizeAxis(t.quantizeAxis,a),o=r.slice(0);o.splice(n,1,...i);let u=Z.size(o),l=e[2].dataType,c=e[0].dataType===22,m=[{type:12,data:u},{type:12,data:s},{type:12,data:n},{type:12,data:t.blockSize},...$e(...e.map((b,w)=>b.dims),o)],g=b=>{let w=$("data",e[0].dataType,e[0].dims.length),I=$("inputIndices",e[1].dataType,e[1].dims.length),R=$("scales",e[2].dataType,e[2].dims.length),T=e.length>3?$("zeroPoint",e[3].dataType,e[3].dims.length):void 0,v=k("output",l,o.length),M=[w,I,R];T&&M.push(T);let D=[{name:"output_size",type:"u32"},{name:"quantize_axis",type:"u32"},{name:"gather_axis",type:"u32"},{name:"block_size",type:"u32"}];return`
        ${b.registerUniforms(D).declareVariables(...M,v)}
        ${b.mainStart()}
        let output_indices = ${v.offsetToIndices("global_idx")};
        var indices_indices = ${I.type.indices}(0);
        ${i.length>1?`
          for (var i: u32 = 0; i < ${i.length}; i++) {
            let index = ${v.indicesGet("output_indices","uniforms.gather_axis + i")};
            ${I.indicesSet("indices_indices","i","index")};
          }`:`indices_indices = ${v.indicesGet("output_indices","uniforms.gather_axis")};`};
        var data_indices = ${w.type.indices}(0);
        for (var i: u32 = 0; i < uniforms.gather_axis; i++) {
          let index = ${v.indicesGet("output_indices","i")};
          ${w.indicesSet("data_indices","i","index")};
        }
        var index_from_indices = ${I.getByIndices("indices_indices")};
        if (index_from_indices < 0) {
          index_from_indices += ${r[n]};
        }
        ${w.indicesSet("data_indices","uniforms.gather_axis","u32(index_from_indices)")};
        for (var i = uniforms.gather_axis + 1; i < ${o.length}; i++) {
          let index = ${v.indicesGet("output_indices",`i + ${i.length} - 1`)};
          ${w.indicesSet("data_indices","i","index")};
        }
        let data_offset = ${w.indicesToOffset("data_indices")};
        let data_index = data_offset % 8;
        // Convert 4-bit packed data to 8-bit packed data.
        let packed_4bit_quantized_data = ${w.getByOffset("data_offset / 8")};
        let packed_8bit_quantized_data = (packed_4bit_quantized_data >> (4 * (data_index % 2))) & 0x0f0f0f0f;
        let quantized_data_vec = ${c?"unpack4xI8":"unpack4xU8"}(u32(packed_8bit_quantized_data));
        let quantized_data = quantized_data_vec[data_index / 2];
        var scale_indices = data_indices;
        let quantize_axis_index = ${R.indicesGet("data_indices","uniforms.quantize_axis")} / uniforms.block_size;
        ${R.indicesSet("scale_indices","uniforms.quantize_axis","quantize_axis_index")};
        var scale = ${R.getByIndices("scale_indices")};
        ${T?`
              let zero_point_indices = scale_indices;
              let zero_point_offset = ${T.indicesToOffset("zero_point_indices")};
              let zero_point_index = zero_point_offset % 8;
              let packed_4bit_zero_points = ${T.getByOffset("zero_point_offset / 8")};
              let packed_8bit_zero_points = (packed_4bit_zero_points >> (4 * (zero_point_index % 2))) & 0x0f0f0f0f;
              let zero_point_vec = ${c?"unpack4xI8":"unpack4xU8"}(u32(packed_8bit_zero_points));
              let zero_point = zero_point_vec[zero_point_index / 2];`:"var zero_point = 0"};
        let dequantized_data = ${Mt(l)}(quantized_data - zero_point) * scale;
        ${v.setByOffset("global_idx","dequantized_data")};
    }`};return{name:"GatherBlockQuantized",shaderCache:{hint:`${t.cacheKey};${e.filter((b,w)=>w!==1).map(b=>b.dims.join("_")).join(";")}`,inputDependencies:Array.from({length:e.length},(b,w)=>"rank")},getRunData:()=>({outputs:[{dims:o,dataType:l}],dispatchGroup:{x:Math.ceil(u/64)},programUniforms:m}),getShaderSource:g}},fp=(e,t)=>{let r=e.inputs;pp(r,t),e.compute(cp(e.inputs,t))},hp=e=>He({blockSize:e.blockSize,gatherAxis:e.gatherAxis,quantizeAxis:e.quantizeAxis})}),mp,gp,yp,wp,hg=x(()=>{"use strict";Ce(),Me(),xt(),X(),mp=e=>{if(!e||e.length!==2)throw new Error("GatherElements requires 2 inputs.");if(e[0].dims.length<1)throw new Error("GatherElements requires that the data input be rank >= 1.");if(e[0].dims.length!==e[1].dims.length)throw new Error(`GatherElements requires that the data input and
                     indices input tensors be of same rank.`)},gp=(e,t)=>{let r=e[0].dims,i=e[0].dataType,a=r.length,n=e[1].dims,s=e[1].dataType,o=Z.normalizeAxis(t.axis,a),u=r[o],l=n.slice(0),c=Z.size(l),m=$("input",i,a),g=$("indicesInput",s,n.length),b=k("output",i,l.length),w=[{type:12,data:c},{type:6,data:u},{type:12,data:o}];return w.push(...$e(r,n,l)),{name:"GatherElements",shaderCache:{inputDependencies:["rank","rank"]},getRunData:()=>({outputs:[{dims:l,dataType:e[0].dataType}],dispatchGroup:{x:Math.ceil(c/64)},programUniforms:w}),getShaderSource:I=>`
      ${I.registerUniform("outputSize","u32").registerUniform("axisDimLimit","i32").registerUniform("axis","u32").declareVariables(m,g,b)}
      ${I.mainStart()}
      ${I.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}

      let outputIndices = ${b.offsetToIndices("global_idx")};

      var idx = ${g.getByOffset("global_idx")};
      if (idx < 0) {
        idx = idx + uniforms.axisDimLimit;
      }
      var inputIndices = ${m.type.indices}(outputIndices);
      ${m.indicesSet("inputIndices","uniforms.axis","u32(idx)")};
      let value = ${m.getByIndices("inputIndices")};

      ${b.setByOffset("global_idx","value")};
  }`}},yp=e=>He({axis:e.axis}),wp=(e,t)=>{let r=e.inputs;mp(r),e.compute(gp(e.inputs,t))}}),bp,_p,vp,$p,mg=x(()=>{"use strict";Ce(),Me(),X(),bp=e=>{if(!e)throw new Error("Input is missing");if(e.length<2||e.length>3)throw new Error("Invaid input number.");if(e.length===3&&e[2].dims.length>2)throw new Error("Invalid input shape of C");if(e[0].dataType!==e[1].dataType||e.length===3&&e[0].dataType!==e[2].dataType)throw new Error("Input types are mismatched")},_p=(e,t)=>{let r=e[0].dims.slice(),i=e[1].dims.slice(),[a,n,s]=Ra.getShapeOfGemmResult(r,t.transA,i,t.transB,e.length===3?e[2].dims:void 0),o=[a,n];if(!o)throw new Error("Can't use gemm on the given tensors");let u=16,l=Math.ceil(n/u),c=Math.ceil(a/u),m=!0,g=Z.size(o),b=[{type:12,data:m?l:g},{type:12,data:a},{type:12,data:n},{type:12,data:s},{type:1,data:t.alpha},{type:1,data:t.beta}],w=["type","type"];e.length===3&&(b.push(...$e(e[2].dims)),w.push("rank")),b.push(...$e(o));let I=T=>{let v="";t.transA&&t.transB?v="value += a[k * uniforms.M + m] * b[n * uniforms.K + k];":t.transA&&!t.transB?v="value += a[k * uniforms.M + m] * b[k * uniforms.N + n];":!t.transA&&t.transB?v="value += a[m * uniforms.K + k] * b[n * uniforms.K + k];":!t.transA&&!t.transB&&(v="value += a[m * uniforms.K + k] * b[k * uniforms.N + n];");let M=t.alpha===1?"":"value *= uniforms.alpha;",D=$("a",e[0].dataType,e[0].dims),P=$("b",e[1].dataType,e[1].dims),V=D.type.value,H=null,J=[D,P];e.length===3&&(H=$("c",e[2].dataType,e[2].dims.length),J.push(H));let se=k("output",e[0].dataType,o.length);J.push(se);let me=[{name:"output_size",type:"u32"},{name:"M",type:"u32"},{name:"N",type:"u32"},{name:"K",type:"u32"},{name:"alpha",type:"f32"},{name:"beta",type:"f32"}];return`
  ${T.registerUniforms(me).declareVariables(...J)}

  ${T.mainStart()}
    ${T.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}

    let m = global_idx / uniforms.N;
    let n = global_idx % uniforms.N;

    var value = ${V}(0);
    for (var k: u32 = 0u; k < uniforms.K; k++) {
      ${v}
    }

    ${M}
    ${H!=null?`let cOffset = ${H.broadcastedIndicesToOffset("vec2(m, n)",se)}; value += ${V}(uniforms.beta) * ${H.getByOffset("cOffset")};`:""}
    output[global_idx] = value;
  }`},R=T=>{let v=$("a",e[0].dataType,e[0].dims),M=$("b",e[1].dataType,e[1].dims),D=null,P=[v,M];e.length===3&&(D=$("c",e[2].dataType,e[2].dims.length),P.push(D));let V=k("output",e[0].dataType,o.length);P.push(V);let H=[{name:"num_tile_n",type:"u32"},{name:"M",type:"u32"},{name:"N",type:"u32"},{name:"K",type:"u32"},{name:"alpha",type:"f32"},{name:"beta",type:"f32"}],J="",se="";t.transA&&t.transB?(se=`
      var col = tile_row_start + local_id.x;
      var row = k_start + local_id.y;
      if (col < uniforms.M && row < uniforms.K) {
        tile_a[local_id.y][local_id.x] = a[row * uniforms.M + col];
      } else {
        tile_a[local_id.y][local_id.x] = ${v.type.value}(0);
      }

      col = k_start + local_id.x;
      row = tile_col_start + local_id.y;
      if (col < uniforms.K && row < uniforms.N) {
        tile_b[local_id.y][local_id.x] = b[row * uniforms.K + col];
      } else {
        tile_b[local_id.y][local_id.x] = ${M.type.value}(0);
      }
      `,J="value += tile_a[k][local_id.y] * tile_b[local_id.x][k];"):t.transA&&!t.transB?(se=`
      var col = tile_row_start + local_id.x;
      var row = k_start + local_id.y;
      if (col < uniforms.M && row < uniforms.K) {
        tile_a[local_id.y][local_id.x] = a[row * uniforms.M + col];
      } else {
        tile_a[local_id.y][local_id.x] = ${v.type.value}(0);
      }

      col = tile_col_start + local_id.x;
      row = k_start + local_id.y;
      if (col < uniforms.N && row < uniforms.K) {
        tile_b[local_id.y][local_id.x] = b[row * uniforms.N + col];
      } else {
        tile_b[local_id.y][local_id.x] = ${M.type.value}(0);
      }
      `,J="value += tile_a[k][local_id.y] * tile_b[k][local_id.x];"):!t.transA&&t.transB?(se=`
      var col = k_start + local_id.x;
      var row = tile_row_start + local_id.y;
      if (col < uniforms.K && row < uniforms.M) {
        tile_a[local_id.y][local_id.x] = a[row * uniforms.K + col];
      } else {
        tile_a[local_id.y][local_id.x] = ${v.type.value}(0);
      }

      col = k_start + local_id.x;
      row = tile_col_start + local_id.y;
      if (col < uniforms.K && row < uniforms.N) {
        tile_b[local_id.y][local_id.x] = b[row * uniforms.K + col];
      } else {
        tile_b[local_id.y][local_id.x] = ${M.type.value}(0);
      }
      `,J="value += tile_a[local_id.y][k] * tile_b[local_id.x][k];"):!t.transA&&!t.transB&&(se=`
      var col = k_start + local_id.x;
      var row = tile_row_start + local_id.y;
      if (col < uniforms.K && row < uniforms.M) {
        tile_a[local_id.y][local_id.x] = a[row * uniforms.K + col];
      } else {
        tile_a[local_id.y][local_id.x] = ${v.type.value}(0);
      }

      col = tile_col_start + local_id.x;
      row = k_start + local_id.y;
      if (col < uniforms.N && row < uniforms.K) {
        tile_b[local_id.y][local_id.x] = b[row * uniforms.N + col];
      } else {
        tile_b[local_id.y][local_id.x] = ${M.type.value}(0);
      }
      `,J="value += tile_a[local_id.y][k] * tile_b[k][local_id.x];");let me=t.alpha===1?"":"value *= uniforms.alpha;";return`
  ${T.registerUniforms(H).declareVariables(...P)}
  var<workgroup> tile_a: array<array<${v.type.storage}, ${u}>, ${u}>;
  var<workgroup> tile_b: array<array<${M.type.storage}, ${u}>, ${u}>;
  ${T.mainStart([u,u,1])}
    let tile_col_start = (workgroup_index % uniforms.num_tile_n) * ${u};
    let tile_row_start = (workgroup_index / uniforms.num_tile_n) * ${u};
    let num_tiles = (uniforms.K - 1) / ${u} + 1;
    var k_start = 0u;
    var value = ${V.type.value}(0);
    for (var t: u32 = 0u; t < num_tiles; t++) {
      ${se}
      k_start = k_start + ${u};
      workgroupBarrier();

      for (var k: u32 = 0u; k < ${u}; k++) {
        ${J}
      }
      workgroupBarrier();
    }

    ${me}
    let m = tile_row_start + local_id.y;
    let n = tile_col_start + local_id.x;
    ${D!=null?`let cOffset = ${D.broadcastedIndicesToOffset("vec2(m, n)",V)}; value += ${V.type.value}(uniforms.beta) * ${D.getByOffset("cOffset")};`:""}
    if (m < uniforms.M && n < uniforms.N) {
      output[m * uniforms.N + n] = value;
    }
  }`};return m?{name:"GemmShared",shaderCache:{hint:`${t.cacheKey}`,inputDependencies:w},getRunData:()=>({outputs:[{dims:o,dataType:e[0].dataType}],dispatchGroup:{x:l*c},programUniforms:b}),getShaderSource:R}:{name:"Gemm",shaderCache:{hint:`${t.cacheKey}`,inputDependencies:w},getRunData:()=>({outputs:[{dims:o,dataType:e[0].dataType}],dispatchGroup:{x:Math.ceil(g/64)},programUniforms:b}),getShaderSource:I}},vp=e=>{let t=e.transA,r=e.transB,i=e.alpha,a=e.beta;return{transA:t,transB:r,alpha:i,beta:a,cacheKey:`${e.transA};${e.transB};${e.alpha===1}`}},$p=(e,t)=>{bp(e.inputs),e.compute(_p(e.inputs,t))}}),vi,qi,ja,Ha,xp,Tp,Ep,Sp,kp,Ip,Ap,Cp,Op,zp,gg=x(()=>{"use strict";Ce(),Me(),xt(),X(),[vi,qi,ja,Ha]=[0,1,2,3],xp=e=>{if(e[0].dims.length!==4)throw new Error("only 4-D tensor is supported.");if(e[0].dims.length!==e[1].dims.length)throw new Error("input dimensions must be equal to grid dimensions");if(e[0].dims.length-2!==e[1].dims[e[1].dims.length-1])throw new Error(`last dimension of grid must be equal to ${e[0].dims.length-2}`);if(e[0].dims[0]!==e[1].dims[0])throw new Error("grid batch size must match input batch size")},Tp=`
  fn gs_get_cubic_coeffs(x: f32) -> vec4<f32> {
    let cubic_alpha = -0.75f;
    let x_abs = abs(x);
    var coeffs: vec4<f32>;
    coeffs[0] = (((cubic_alpha * (x_abs + 1) - 5 * cubic_alpha) * (x_abs + 1) + 8 * cubic_alpha) * (x_abs + 1) - 4 * cubic_alpha);
    coeffs[1] = (((cubic_alpha + 2) * x_abs - (cubic_alpha + 3)) * x_abs * x_abs + 1);
    coeffs[2] = (((cubic_alpha + 2) * (1 - x_abs) - (cubic_alpha + 3)) * (1 - x_abs) * (1 - x_abs) + 1);
    coeffs[3] = (((cubic_alpha * (2 - x_abs) - 5 * cubic_alpha) * (2 - x_abs) + 8 * cubic_alpha) * (2 - x_abs) - 4 * cubic_alpha);
    return coeffs;
  }
`,Ep=e=>`
  fn gs_bicubic_interpolate(p: mat4x4<${e}>, x: f32, y: f32) -> ${e} {
    var v: vec4<f32>;
    var coeffs = gs_get_cubic_coeffs(x);
    for (var i = 0; i < 4; i++) {
      v[i] = coeffs[0] * p[i][0] + coeffs[1] * p[i][1] + coeffs[2] * p[i][2] + coeffs[3] * p[i][3];
    }
    coeffs = gs_get_cubic_coeffs(y);
    let pixel = ${e}(coeffs[0] * v[0] + coeffs[1] * v[1] + coeffs[2] * v[2] + coeffs[3] * v[3]);
    return pixel;
  }
`,Sp=e=>`
  fn gs_denormalize(n: f32, length: i32) -> f32 {
    ${e.alignCorners===0?`
    // alignCorners: false => [-1, 1] to [-0.5, length - 0.5]
    return ((n + 1.0) * f32(length) - 1.0) / 2.0;
    `:`
    // alignCorners: true => [-1, 1] to [0, length - 1]
    return (n + 1.0) / 2.0 * (f32(length - 1));
    `}
  }
`,kp=e=>`
  ${e.paddingMode==="reflection"?`
      fn gs_reflect(x: i32, x_min: f32, x_max: f32) -> u32 {
        var dx = 0.0;
        var fx = f32(x);
        let range = x_max - x_min;
        if (fx < x_min) {
          dx = x_min - fx;
          let n = u32(dx / range);
          let r = dx - f32(n) * range;
          if (n % 2 == 0) {
            fx = x_min + r;
          } else {
            fx = x_max - r;
          }
        } else if (fx > x_max) {
          dx = fx - x_max;
          let n = u32(dx / range);
          let r = dx - f32(n) * range;
          if (n % 2 == 0) {
            fx = x_max - r;
          } else {
            fx = x_min + r;
          }
        }
        return u32(fx);
      }`:""}
`,Ip=(e,t,r)=>`
  fn pixel_at_grid(r: i32, c: i32, H: i32, W: i32, batch: u32, channel: u32, border: vec4<f32>) -> ${t} {
     var pixel = ${t}(0);
     var indices = vec4<u32>(0);
     indices[${vi}] = batch;
     indices[${qi}] = channel;`+(()=>{switch(r.paddingMode){case"zeros":return`
          if (r >= 0 && r < H && c >=0 && c < W) {
            indices[${ja}] = u32(r);
            indices[${Ha}] = u32(c);
          } else {
            return ${t}(0);
          }
        `;case"border":return`
          indices[${ja}] = u32(clamp(r, 0, H - 1));
          indices[${Ha}] = u32(clamp(c, 0, W - 1));
        `;case"reflection":return`
          indices[${ja}] = gs_reflect(r, border[1], border[3]);
          indices[${Ha}] = gs_reflect(c, border[0], border[2]);
        `;default:throw new Error(`padding mode ${r.paddingMode} is not supported`)}})()+`
    return ${e.getByIndices("indices")};
  }
`,Ap=(e,t,r)=>(()=>{switch(r.mode){case"nearest":return`
          let result = pixel_at_grid(i32(round(y)), i32(round(x)), H_in, W_in, indices[${vi}], indices[${qi}], border);
        `;case"bilinear":return`
          let x1 = i32(floor(x));
          let y1 = i32(floor(y));
          let x2 = x1 + 1;
          let y2 = y1 + 1;

          let p11 = pixel_at_grid(y1, x1, H_in, W_in, indices[${vi}], indices[${qi}], border);
          let p12 = pixel_at_grid(y1, x2, H_in, W_in, indices[${vi}], indices[${qi}], border);
          let p21 = pixel_at_grid(y2, x1, H_in, W_in, indices[${vi}], indices[${qi}], border);
          let p22 = pixel_at_grid(y2, x2, H_in, W_in, indices[${vi}], indices[${qi}], border);

          let dx2 = ${t}(f32(x2) - x);
          let dx1 = ${t}(x - f32(x1));
          let dy2 = ${t}(f32(y2) - y);
          let dy1 = ${t}(y - f32(y1));
          let result = dy2 * (dx2 * p11 + dx1 * p12) + dy1 * (dx2 * p21 + dx1 * p22);
        `;case"bicubic":return`
          let x0 = i32(floor(x)) - 1;
          let y0 = i32(floor(y)) - 1;
          var p: mat4x4<${t}>;
          for (var h = 0; h < 4; h++) {
            for (var w = 0; w < 4; w++) {
              p[h][w] = pixel_at_grid(h + y0, w + x0, H_in, W_in, indices[${vi}], indices[${qi}], border);
            }
          }

          let dx = x - f32(x0 + 1);
          let dy = y - f32(y0 + 1);
          let result = gs_bicubic_interpolate(p, dx, dy);
        `;default:throw new Error(`mode ${r.mode} is not supported`)}})()+`${e.setByOffset("global_idx","result")}`,Cp=(e,t)=>{let r=$("x",e[0].dataType,e[0].dims.length),i=[e[1].dims[0],e[1].dims[1],e[1].dims[2]],a=$("grid",e[1].dataType,i.length,2),n=[e[0].dims[0],e[0].dims[1],e[1].dims[1],e[1].dims[2]];t.format==="NHWC"&&(n=[e[0].dims[0],e[1].dims[1],e[1].dims[2],e[0].dims[3]],[vi,qi,ja,Ha]=[0,3,1,2]);let s=k("output",e[0].dataType,n.length),o=r.type.value,u=Z.size(n),l=[{type:12,data:u},...$e(e[0].dims,i,n)],c=m=>`
  ${m.registerUniform("output_size","u32").declareVariables(r,a,s)}
  ${Tp}
  ${Ep(o)}
  ${Sp(t)}
  ${kp(t)}
  ${Ip(r,o,t)}

  ${m.mainStart()}
    ${m.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
      let H_in = i32(uniforms.x_shape[${ja}]);
      let W_in = i32(uniforms.x_shape[${Ha}]);

      ${t.alignCorners===0?`
      let x_min = -0.5;
      let x_max = f32(W_in) - 0.5;
      let y_min = -0.5;
      let y_max = f32(H_in) - 0.5;
      `:`
      let x_min = 0.0;
      let x_max = f32(W_in) - 1.0;
      let y_min = 0.0;
      let y_max = f32(H_in) - 1.0;
      `};
      let border = vec4<f32>(x_min, y_min, x_max, y_max);

      let indices = ${s.offsetToIndices("global_idx")};
      var grid_indices = vec3<u32>(indices[${vi}], indices[${ja}], indices[${Ha}]);
      let nxy = ${a.getByIndices("grid_indices")};
      var x = gs_denormalize(f32(nxy[0]), W_in);
      var y = gs_denormalize(f32(nxy[1]), H_in);

      ${Ap(s,o,t)}
  }`;return{name:"GridSample",shaderCache:{hint:`${t.cacheKey}`,inputDependencies:["type","type"]},getRunData:m=>{let g=Z.size(n);return{outputs:[{dims:n,dataType:m[0].dataType}],dispatchGroup:{x:Math.ceil(g/64)},programUniforms:l}},getShaderSource:c}},Op=(e,t)=>{xp(e.inputs),e.compute(Cp(e.inputs,t))},zp=e=>He({alignCorners:e.align_corners,mode:e.mode,paddingMode:e.padding_mode,format:e.format})}),br,Rp,Bp,Xs,Mp,Sn,Dp,Pp=x(()=>{"use strict";Ce(),Me(),xt(),Li(),$s(),X(),st(),br=(e,t)=>e.length>t&&e[t].dims.length>0?e[t]:void 0,Rp=(e,t)=>{let r=e[0],i=br(e,1),a=br(e,2),n=br(e,3),s=br(e,4),o=br(e,5),u=br(e,6),l=br(e,7);if(r.dims.length!==3&&r.dims.length!==5)throw new Error("Input query is expected to have 3 or 5 dimensions");let c=r.dims[0],m=r.dims[1],g=r.dims.length===3?r.dims[2]:t.numHeads*r.dims[4],b=m,w=0,I=0,R=Math.floor(g/t.numHeads);if(u&&l&&Z.size(u.dims)&&Z.size(l.dims)){if(u.dims.length!==4)throw new Error('Input "past_key" is expected to have 4 dimensions');if(u.dims[0]!==c||u.dims[1]!==t.numHeads||u.dims[3]!==R)throw new Error('Input "past_key" shape (batch_size, num_heads, past_sequence_length, head_size)');if(l.dims[0]!==c||l.dims[1]!==t.numHeads||l.dims[3]!==R)throw new Error('Input "past_value" shape (batch_size, num_heads, past_sequence_length, head_size)');if(u.dims[2]!==l.dims[2])throw new Error('Input "past_key" and "past_value" shall have same dim 2 (past_sequence_length)');if(l.dims.length!==4)throw new Error('Input "past_value" is expected to have 4 dimensions');w=u.dims[2],I=u.dims[2]}else if(u&&Z.size(u.dims)||l&&Z.size(l.dims))throw new Error('Input "past_key" and "past_value" shall be both present or both absent');let T;if(i&&Z.size(i.dims)>0){if(r.dims.length!==3)throw new Error('Input "query" is expected to have 3 dimensions when key is given');if(i.dims.length<3||i.dims.length>5)throw new Error('Input "key" is expected to have 3, 4, or 5 dimensions');if(r.dims[0]!==i.dims[0])throw new Error('Input "query" and "key" shall have same dim 0 (batch size)');if(i.dims.length===3){if(i.dims[2]!==r.dims[2])throw new Error('Input "query" and "key" shall have same dim 2 (hidden_size)');T=2,b=i.dims[1]}else if(i.dims.length===5){if(i.dims[2]!==t.numHeads||i.dims[3]!==2||i.dims[4]!==R)throw new Error('Expect "key" shape (batch_size, kv_sequence_length, num_heads, 2, head_size) for packed kv');if(a)throw new Error('Expect "value" be none when "key" has packed kv format.');T=5,b=i.dims[1]}else{if(i.dims[1]!==t.numHeads||i.dims[3]!==R)throw new Error('Expect "key" shape (batch_size, num_heads, kv_sequence_length, head_size) for past_key');T=0,b=i.dims[2]}}else{if(r.dims.length!==5)throw new Error('Input "query" is expected to have 5 dimensions when key is empty');if(r.dims[2]!==t.numHeads||r.dims[3]!==3)throw new Error('Expect "query" shape (batch_size, kv_sequence_length, num_heads, 3, head_size) for packed kv');T=3}if(n&&Z.size(n.dims)>0){if(n.dims.length!==1)throw new Error('Input "bias" is expected to have 1 dimension');if(i&&i.dims.length===5&&i.dims[3]===2)throw new Error("bias is not allowed for packed kv.")}let v=w+b,M=0;if(s&&Z.size(s.dims)>0){M=8;let H=s.dims;throw H.length===1?H[0]===c?M=1:H[0]===3*c+2&&(M=3):H.length===2&&H[0]===c&&H[1]===v&&(M=5),M===8?new Error('Input "key_padding_mask" shape shall be (batch_size) or (batch_size, total_sequence_length)'):new Error("Mask not supported")}let D=!1,P=g;if(a&&Z.size(a.dims)>0){if(a.dims.length!==3&&a.dims.length!==4)throw new Error('Input "value" is expected to have 3 or 4 dimensions');if(r.dims[0]!==a.dims[0])throw new Error('Input "query" and "value" shall have same dim 0 (batch_size)');if(a.dims.length===3){if(b!==a.dims[1])throw new Error('Input "key" and "value" shall have the same dim 1 (kv_sequence_length)');P=a.dims[2]}else{if(b!==a.dims[2])throw new Error('Input "key" and "value" shall have the same dim 2 (kv_sequence_length)');P=a.dims[1]*a.dims[3],D=!0}}let V=!1;if(s&&Z.size(s.dims)>0)throw new Error("Key padding mask is not supported");if(o&&Z.size(o.dims)>0){if(o.dims.length!==4)throw new Error('Input "attention_bias" is expected to have 4 dimensions');if(o.dims[0]!==c||o.dims[1]!==t.numHeads||o.dims[2]!==m||o.dims[3]!==v)throw new Error('Expect "attention_bias" shape (batch_size, num_heads, sequence_length, total_sequence_length)')}return{batchSize:c,sequenceLength:m,pastSequenceLength:w,kvSequenceLength:b,totalSequenceLength:v,maxSequenceLength:I,inputHiddenSize:0,hiddenSize:g,vHiddenSize:P,headSize:R,vHeadSize:Math.floor(P/t.numHeads),numHeads:t.numHeads,isUnidirectional:!1,pastPresentShareBuffer:!1,maskFilterValue:t.maskFilterValue,maskType:M,scale:t.scale,broadcastResPosBias:V,passPastInKv:D,qkvFormat:T}},Bp=e=>He({...e}),Xs=He({perm:[0,2,1,3]}),Mp=(e,t,r,i,a,n,s)=>{let o=[i,a,n],u=Z.size(o),l=[{type:12,data:u},{type:12,data:s},{type:12,data:n}],c=m=>{let g=k("qkv_with_bias",t.dataType,o),b=$("qkv",t.dataType,o),w=$("bias",r.dataType,o),I=[{name:"output_size",type:"u32"},{name:"bias_offset",type:"u32"},{name:"hidden_size",type:"u32"}];return`
  ${m.registerUniforms(I).declareVariables(b,w,g)}
  ${m.mainStart()}
    ${m.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
    let bias_offset_idx = (global_idx % uniforms.hidden_size) + uniforms.bias_offset;

    qkv_with_bias[global_idx] = qkv[global_idx] + bias[bias_offset_idx];
  }`};return e.compute({name:"MultiHeadAttentionAddBias",shaderCache:{inputDependencies:["type","type"]},getRunData:()=>({outputs:[{dims:o,dataType:t.dataType,gpuDataType:0}],dispatchGroup:{x:Math.ceil(u/64)},programUniforms:l}),getShaderSource:c},{inputs:[t,r],outputs:[-1]})[0]},Sn=(e,t,r,i,a,n,s,o)=>{let u=n;if(s&&Z.size(s.dims)>0){if(i===1)throw new Error("AddBiasReshape is not implemented. Please export your model with packed QKV or KV");return u=Mp(e,n,s,t,i,r*a,o),u=u.reshape([t,i,r,a]),r===1||i===1?u:e.compute(Je(u,Xs.perm),{inputs:[u],outputs:[-1]})[0]}else return n.dims.length===3&&(u=n.reshape([t,i,r,a])),r===1||i===1?u:e.compute(Je(u,Xs.perm),{inputs:[u],outputs:[-1]})[0]},Dp=(e,t)=>{let r=Rp(e.inputs,t),i=e.inputs[0],a=br(e.inputs,1),n=br(e.inputs,2),s=br(e.inputs,3),o=br(e.inputs,4),u=br(e.inputs,5),l=br(e.inputs,6),c=br(e.inputs,7);if(i.dims.length===5)throw new Error("Packed QKV is not implemented");if((a==null?void 0:a.dims.length)===5)throw new Error("Packed KV is not implemented");let m=a&&n&&a.dims.length===4&&n.dims.length===4,g=Sn(e,r.batchSize,r.numHeads,r.sequenceLength,r.headSize,i,s,0);if(m)return _n(e,g,a,n,o,void 0,l,c,u,r);if(!a||!n)throw new Error("key and value must be provided");let b=Sn(e,r.batchSize,r.numHeads,r.kvSequenceLength,r.headSize,a,s,r.hiddenSize),w=Sn(e,r.batchSize,r.numHeads,r.kvSequenceLength,r.vHeadSize,n,s,2*r.hiddenSize);_n(e,g,b,w,o,void 0,l,c,u,r)}}),Up,Lp,Np,Fp,Qs,Vp,qp,Gp=x(()=>{"use strict";Ce(),Me(),xt(),X(),Up=e=>{if(!e||e.length<1)throw new Error("too few inputs")},Lp=(e,t)=>{let r=[],i=t.numOutputs;return e[1].dims[0]>0&&(e[1].getBigInt64Array().forEach(a=>r.push(Number(a))),i=r.length),He({numOutputs:i,axis:t.axis,splitSizes:r})},Np=e=>`
fn calculateOutputIndex(index: u32) -> u32 {
    for (var i: u32 = 0u; i < ${e}u; i += 1u ) {
    if (index < ${y("uniforms.size_in_split_axis","i",e)}) {
        return i;
    }
    }
    return ${e}u;
}`,Fp=e=>{let t=e.length,r=[];for(let i=0;i<t;++i){let a=e[i].setByIndices("indices","input[global_idx]");t===1?r.push(a):i===0?r.push(`if (output_number == ${i}u) { ${a} }`):i===t-1?r.push(`else { ${a} }`):r.push(`else if (output_number == ${i}) { ${a} }`)}return`
      fn writeBufferData(output_number: u32, indices: ${e[0].type.indices}, global_idx: u32) {
        ${r.join(`
`)}
      }`},Qs=(e,t)=>{let r=e[0].dims,i=Z.size(r),a=e[0].dataType,n=Z.normalizeAxis(t.axis,r.length),s=new Array(t.numOutputs),o=$("input",a,r.length),u=new Array(t.numOutputs),l=[],c=[],m=0,g=[{type:12,data:i}];for(let w=0;w<t.numOutputs;w++){m+=t.splitSizes[w],u[w]=m;let I=r.slice();I[n]=t.splitSizes[w],c.push(I),s[w]=k(`output${w}`,a,I.length),l.push({dims:c[w],dataType:e[0].dataType})}g.push({type:12,data:u},...$e(r,...c));let b=w=>`
  ${w.registerUniform("input_size","u32").registerUniform("size_in_split_axis","u32",u.length).declareVariables(o,...s)}
  ${Np(u.length)}
  ${Fp(s)}

  ${w.mainStart()}
    ${w.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.input_size")}

    var indices = ${o.offsetToIndices("global_idx")};
    var index = ${o.indicesGet("indices",n)};
    let output_number = calculateOutputIndex(index);
    if (output_number != 0) {
      index -= ${y("uniforms.size_in_split_axis","output_number - 1u",u.length)};
      ${o.indicesSet("indices",n,"index")};
    }
    writeBufferData(output_number, indices, global_idx);
  }`;return{name:"Split",shaderCache:{hint:t.cacheKey,inputDependencies:["rank"]},getShaderSource:b,getRunData:()=>({outputs:l,dispatchGroup:{x:Math.ceil(i/64)},programUniforms:g})}},Vp=(e,t)=>{Up(e.inputs);let r=e.inputs.length===1?t:Lp(e.inputs,t);e.compute(Qs(e.inputs,r),{inputs:[0]})},qp=e=>{let t=e.axis,r=e.splitSizes,i=e.numOutputs<0?r.length:e.numOutputs;if(i!==r.length)throw new Error("numOutputs and splitSizes length must be equal");return He({axis:t,numOutputs:i,splitSizes:r})}}),Wp,ts,jp,Hp=x(()=>{"use strict";Ce(),Me(),xt(),X(),Wp=(e,t)=>{let[r,i,a,n]=e,{numHeads:s,rotaryEmbeddingDim:o}=t;if(r.dims.length!==3&&r.dims.length!==4)throw new Error(`Input 'x' is expected to have 3 or 4 dimensions, got ${r.dims.length}`);if(!Z.areEqual(i.dims,[])&&!Z.areEqual(i.dims,[1])&&i.dims.length!==2)throw new Error(`Input 'position_ids' is expected to have 0, 1, or 2 dimensions, got ${i.dims.length}`);if(a.dims.length!==2)throw new Error(`Input 'cos_cache' is expected to have 2 dimensions, got ${a.dims.length}`);if(n.dims.length!==2)throw new Error(`Input 'sin_cache' is expected to have 2 dimensions, got ${n.dims.length}`);if(!Z.areEqual(a.dims,n.dims))throw new Error("Inputs 'cos_cache' and 'sin_cache' are expected to have the same shape");if(o>0&&s===0)throw new Error("num_heads must be provided if rotary_embedding_dim is specified");let u=r.dims[0],l=r.dims[r.dims.length-2],c=a.dims[0],m=Z.sizeFromDimension(r.dims,1)/l,g=o===0?a.dims[1]*2:m/s;if(o>g)throw new Error("rotary_embedding_dim must be less than or equal to head_size");if(i.dims.length===2){if(u!==i.dims[0])throw new Error(`Input 'position_ids' dimension 0 should be of size batch_size, got ${i.dims[0]}`);if(l!==i.dims[1])throw new Error(`Input 'position_ids' dimension 1 should be of size sequence_length, got ${i.dims[1]}`)}if(l>c)throw new Error("Updating cos_cache and sin_cache in RotaryEmbedding is not currently supported");if(g/2!==a.dims[1]&&o/2!==a.dims[1])throw new Error(`Input 'cos_cache' dimension 1 should be same as head_size / 2 or rotary_embedding_dim / 2, got ${a.dims[1]}`)},ts=(e,t)=>{let{interleaved:r,numHeads:i,rotaryEmbeddingDim:a,scale:n}=t,s=e[0].dims[0],o=Z.sizeFromDimension(e[0].dims,1),u=e[0].dims[e[0].dims.length-2],l=o/u,c=e[2].dims[1],m=a===0?c*2:l/i,g=new Array(s,u,l/m,m-c),b=Z.computeStrides(g),w=[{type:1,data:n},{type:12,data:g},{type:12,data:b},...e[0].dims.length===3?new Array({type:12,data:[o,l,m,1]}):[],...e[0].dims.length===4?new Array({type:12,data:[o,m,u*m,1]}):[],...$e(e[0].dims,e[1].dims,e[2].dims,e[3].dims,e[0].dims)],I=R=>{let T=$("input",e[0].dataType,e[0].dims.length),v=$("position_ids",e[1].dataType,e[1].dims.length),M=$("cos_cache",e[2].dataType,e[2].dims.length),D=$("sin_cache",e[3].dataType,e[3].dims.length),P=k("output",e[0].dataType,e[0].dims.length);return R.registerUniforms([{name:"scale",type:"f32"},{name:"global_shape",type:"u32",length:g.length},{name:"global_strides",type:"u32",length:b.length},{name:"input_output_strides",type:"u32",length:b.length}]),`
        ${R.declareVariables(T,v,M,D,P)}

        ${R.mainStart(Vr)}
          let half_rotary_emb_dim = uniforms.${M.name}_shape[1];
          let bsnh = global_idx / uniforms.global_strides % uniforms.global_shape;
          let size = uniforms.global_shape[0] * uniforms.global_strides[0];
          ${R.guardAgainstOutOfBoundsWorkgroupSizes("size")}

          if (bsnh[3] < half_rotary_emb_dim) {
            let position_ids_idx =
                ${v.broadcastedIndicesToOffset("bsnh.xy",k("",v.type.tensor,2))};
            let position_id =
                u32(${v.getByOffset("position_ids_idx")}) + select(0, bsnh[1], position_ids_idx == 0);
            let i = dot(bsnh, uniforms.input_output_strides) + select(0, bsnh[3], ${r});
            let j = i + select(half_rotary_emb_dim, 1, ${r});
            let re = ${T.getByOffset("i")} * ${M.get("position_id","bsnh[3]")} -
                ${T.getByOffset("j")} * ${D.get("position_id","bsnh[3]")};
            ${P.setByOffset("i","re")}
            let im = ${T.getByOffset("i")} * ${D.get("position_id","bsnh[3]")} +
                ${T.getByOffset("j")} * ${M.get("position_id","bsnh[3]")};
            ${P.setByOffset("j","im")}
          } else {
            let k = dot(bsnh, uniforms.input_output_strides) + half_rotary_emb_dim;
            ${P.setByOffset("k",T.getByOffset("k"))}
          }
        }`};return{name:"RotaryEmbedding",shaderCache:{hint:He({interleaved:r}).cacheKey,inputDependencies:["rank","rank","rank","rank"]},getShaderSource:I,getRunData:()=>({outputs:[{dims:e[0].dims,dataType:e[0].dataType}],dispatchGroup:{x:Math.ceil(Z.size(g)/Vr)},programUniforms:w})}},jp=(e,t)=>{Wp(e.inputs,t),e.compute(ts(e.inputs,t))}}),Kp,Zp,Ys,Xp,Qp,yg=x(()=>{"use strict";xt(),Ce(),$s(),Pp(),Gp(),st(),Hp(),X(),Kp=(e,t)=>{if(t.doRotary&&e.length<=7)throw new Error("cos_cache and sin_cache inputs are required if do_rotary is specified");let r=e[0],i=e[1],a=e[2],n=e[3],s=e[4];if(t.doRotary!==0&&e.length<=7)throw new Error("cos_cast and sin_cache are expected if do_rotary attribute is non-zero");if(t.localWindowSize!==-1)throw new Error("Local attention is not supported");if(t.softcap!==0)throw new Error("Softcap is not supported");if(t.rotaryInterleaved!==0)throw new Error("Rotary interleaved is not supported");if(t.smoothSoftmax)throw new Error("Smooth softmax is not supported");if(r.dims.length!==3&&r.dims.length!==5)throw new Error("Input query is expected to have 3 or 5 dimensions");let o=!1,u=r.dims[0],l=r.dims[1],c=r.dims.length===3?o?r.dims[2]/3:r.dims[2]:t.numHeads*r.dims[4],m=l,g=0,b=!i||i.dims.length===0,w=Math.floor(b?c/(t.numHeads+2*t.kvNumHeads):c/t.numHeads);b&&(c=w*t.numHeads);let I=n&&n.dims.length!==0,R=s&&s.dims.length!==0;if(I&&n.dims.length===4&&n.dims[0]===u&&n.dims[1]!==t.kvNumHeads&&n.dims[2]===t.kvNumHeads&&n.dims[3]===w)throw new Error("BSNH pastKey/pastValue is not supported");if(I&&R){if(n.dims.length!==4)throw new Error('Input "past_key" is expected to have 4 dimensions');if(s.dims.length!==4)throw new Error('Input "past_value" is expected to have 4 dimensions');g=n.dims[2]}else if(I||R)throw new Error('Input "past_key" and "past_value" shall be both present or both absent');let T=1;if(i&&i.dims.length>0){if(r.dims.length!==3)throw new Error('Input "query" is expected to have 3 dimensions when key is given');if(i.dims.length<3||i.dims.length>5)throw new Error('Input "key" is expected to have 3, 4, or 5 dimensions');if(r.dims[0]!==i.dims[0])throw new Error('Input "query" and "key" shall have same dim 0 (batch size)');if(i.dims.length===3){if(r.dims[2]%i.dims[2]!==0)throw new Error('Dimension 2 of "query" should be a multiple of "key"');m=i.dims[1]}else if(i.dims.length===5){if(i.dims[2]!==t.numHeads||i.dims[3]!==2||i.dims[4]!==w)throw new Error('Expect "key" shape (batch_size, kv_sequence_length, num_heads, 2, head_size) for packed kv');if(a)throw new Error('Expect "value" be none when "key" has packed kv format.');m=i.dims[1]}else{if(i.dims[1]!==t.numHeads||i.dims[3]!==w)throw new Error('Expect "key" shape (batch_size, num_heads, kv_sequence_length, head_size) for past_key');m=i.dims[2]}}else{if(r.dims.length!==3&&r.dims.length!==5)throw new Error('Input "query" is expected to have 3 or 5 dimensions when key is empty');if(r.dims.length===5&&(r.dims[2]!==t.numHeads||r.dims[3]!==3))throw new Error('Expect "query" shape (batch_size, kv_sequence_length, num_heads, 3, head_size) for packed kv');T=3}let v=0,M=!1,D=t.kvNumHeads?w*t.kvNumHeads:c;if(a&&a.dims.length>0){if(a.dims.length!==3&&a.dims.length!==4)throw new Error('Input "value" is expected to have 3 or 4 dimensions');if(r.dims[0]!==a.dims[0])throw new Error('Input "query" and "value" shall have same dim 0 (batch_size)');if(a.dims.length===3){if(m!==a.dims[1])throw new Error('Input "key" and "value" shall have the same dim 1 (kv_sequence_length)');D=a.dims[2]}else{if(m!==a.dims[2])throw new Error('Input "past_key" and "past_value" shall have the same dim 2 (kv_sequence_length)');D=a.dims[1]*a.dims[3],M=!0}}let P=e.length>4?e[5]:void 0;if(P){if(P.dims.length===0)throw new Error("seqlens_k must be at least 1D, got scalar.");let V=P.dims.reduce((H,J)=>H*J,1);if(V!==u)throw new Error(`seqlens_k must have batch_size (${u}) elements, got ${V}.`);for(let H=0;H<P.dims.length;H++)if(P.dims[H]!==1&&P.dims[H]!==u)throw new Error(`seqlens_k has unexpected shape. Each dimension must be 1 or batch_size (${u}), got dims[${H}] = ${P.dims[H]}.`)}return{batchSize:u,sequenceLength:l,pastSequenceLength:g,kvSequenceLength:m,totalSequenceLength:-1,maxSequenceLength:-1,inputHiddenSize:0,hiddenSize:c,vHiddenSize:D,headSize:w,vHeadSize:Math.floor(D/t.kvNumHeads),numHeads:t.numHeads,kvNumHeads:t.kvNumHeads,nReps:t.numHeads/t.kvNumHeads,pastPresentShareBuffer:!1,maskType:v,scale:t.scale,broadcastResPosBias:!1,passPastInKv:M,qkvFormat:T}},Zp=He({perm:[0,2,1,3]}),Ys=(e,t,r)=>{let i=t,a=r.kvNumHeads;return t.dims.length===3&&r.kvSequenceLength!==0&&(i=t.reshape([r.batchSize,r.kvSequenceLength,a,r.headSize]),i=e.compute(Je(i,Zp.perm),{inputs:[i],outputs:[-1]})[0]),i},Xp=(e,t,r,i)=>{let a=7,n=["type","type"],s=[e*t],o=e*t,u=[{type:12,data:o},{type:12,data:t},{type:12,data:e}],l=c=>{let m=$("seq_lens",r.dataType,r.dims),g=$("total_seq_lens",i.dataType,i.dims),b=k("pos_ids",a,s),w=[{name:"output_size",type:"u32"},{name:"sequence_length",type:"u32"},{name:"batch_size",type:"u32"}];return`
  ${c.registerUniforms(w).declareVariables(m,g,b)}
  ${c.mainStart()}
    ${c.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
    let total_sequence_length = u32(${g.getByOffset("0")});
    let is_subsequent_prompt = uniforms.sequence_length > 1 && uniforms.sequence_length != total_sequence_length;
    let is_first_prompt = !is_subsequent_prompt && uniforms.sequence_length == total_sequence_length;
    let batch_idx = global_idx / uniforms.sequence_length;
    let sequence_idx = i32(global_idx % uniforms.sequence_length);
    var pos_id: i32 = 0;
    let seqlen = ${m.getByOffset("batch_idx")};
    let total_seqlen = seqlen + 1;
    if (is_first_prompt) {
      if (sequence_idx < total_seqlen) {
        pos_id = sequence_idx;
      } else {
        pos_id = 1;
      }
      ${b.setByOffset("global_idx","pos_id")}
    } else if (is_subsequent_prompt) {
      let past_seqlen = total_seqlen - i32(uniforms.sequence_length);
      if (past_seqlen + sequence_idx < total_seqlen) {
        pos_id = past_seqlen + sequence_idx;
      } else {
        pos_id = 1;
      }
      ${b.setByOffset("global_idx","pos_id")}
    } else if (global_idx < uniforms.batch_size) {
      ${b.setByOffset("global_idx","seqlen")}
    };
  }
  `};return{name:"GeneratePositionIds",shaderCache:{hint:`${e};${t}`,inputDependencies:n},getRunData:()=>({outputs:[{dims:s,dataType:a}],dispatchGroup:{x:Math.ceil(o/64)},programUniforms:u}),getShaderSource:l}},Qp=(e,t)=>{var D;if(e.inputs.length>14&&e.inputs[14]||e.inputs.length>15&&e.inputs[15])throw new Error("GroupQueryAttention (JSEP): q_norm_weight / k_norm_weight inputs are not supported. The per-head Q/K RMS normalization prologue is implemented only on the CUDA and native WebGPU EPs.");let r=Kp(e.inputs,t);if(e.inputs[0].dims.length===5)throw new Error("Packed QKV is not implemented");if(((D=e.inputs[1])==null?void 0:D.dims.length)===5)throw new Error("Packed KV is not implemented");let i=e.inputs[0],a=e.inputs[1]&&e.inputs[1].dims.length>0?e.inputs[1]:void 0,n=e.inputs[2]&&e.inputs[2].dims.length>0?e.inputs[2]:void 0,s=e.inputs[3]&&e.inputs[3].dims.length!==0?e.inputs[3]:void 0,o=e.inputs[4]&&e.inputs[4].dims.length!==0?e.inputs[4]:void 0,u=e.inputs.length>4?e.inputs[5]:void 0,l=e.inputs.length>5?e.inputs[6]:void 0,c=r.kvNumHeads?r.kvNumHeads:r.numHeads,m=He({axis:2,numOutputs:3,splitSizes:[r.numHeads*r.headSize,c*r.headSize,c*r.headSize]}),[g,b,w]=!a&&!n?e.compute(Qs([i],m),{inputs:[i],outputs:[-1,-1,-1]}):[i,a,n],I,R;if(t.doRotary){let P=e.compute(Xp(r.batchSize,r.sequenceLength,u,l),{inputs:[u,l],outputs:[-1]})[0],V=e.inputs[7],H=e.inputs[8],J=He({interleaved:t.rotaryInterleaved!==0,numHeads:r.numHeads,rotaryEmbeddingDim:0,scale:t.scale}),se=[g,P,V,H],me=[-1];I=e.compute(ts(se,J),{inputs:se,outputs:me})[0],se.splice(0,1,b);let Oe=He({interleaved:t.rotaryInterleaved!==0,numHeads:r.kvNumHeads,rotaryEmbeddingDim:0,scale:t.scale});R=e.compute(ts(se,Oe),{inputs:se,outputs:me})[0]}let T=Sn(e,r.batchSize,r.numHeads,r.sequenceLength,r.headSize,t.doRotary?I:g,void 0,0),v=Ys(e,t.doRotary?R:b,r),M=Ys(e,w,r);_n(e,T,v,M,void 0,void 0,s,o,void 0,r,u,l)}}),Js,Yp,Jp,ec,wg=x(()=>{"use strict";Ce(),Me(),st(),X(),Js=(e,t,r,i,a,n,s,o)=>{let u=_t(n),l=u===1?"f32":`vec${u}f`,c=u===1?"vec2f":`mat2x${u}f`,m=a*s,g=64;m===1&&(g=256);let b=[a,s,n/u],w=[a,s,2],I=["rank","type","type"],R=[];R.push(...$e(b,w));let T=v=>{let M=$("x",t.dataType,3,u),D=$("scale",r.dataType,r.dims),P=$("bias",i.dataType,i.dims),V=k("output",1,3,2),H=[M,D,P,V];return`
  var<workgroup> workgroup_shared : array<${c}, ${g}>;
  const workgroup_size = ${g}u;
  ${v.declareVariables(...H)}
  ${v.mainStart(g)}
    let batch = workgroup_index / uniforms.x_shape[1];
    let channel = workgroup_index % uniforms.x_shape[1];
    let hight = uniforms.x_shape[2];
    // initialize workgroup memory
    var sum = ${l}(0);
    var squared_sum = ${l}(0);
    for (var h = local_idx; h < hight; h += workgroup_size) {
      let value = ${l}(${M.get("batch","channel","h")});
      sum += value;
      squared_sum += value * value;
    }
    workgroup_shared[local_idx] = ${c}(sum, squared_sum);
    workgroupBarrier();

    for (var currSize = workgroup_size >> 1;  currSize > 0; currSize = currSize >> 1) {
      if (local_idx < currSize) {
        workgroup_shared[local_idx] = workgroup_shared[local_idx] + workgroup_shared[local_idx + currSize];
      }
      workgroupBarrier();
    }
    if (local_idx == 0) {
      let sum_final = ${f("workgroup_shared[0][0]",u)} / f32(hight * ${u});
      let squared_sum_final = ${f("workgroup_shared[0][1]",u)} / f32(hight * ${u});

      let inv_std_dev = inverseSqrt(squared_sum_final - sum_final * sum_final + f32(${o}));
      let channel_scale = inv_std_dev * f32(scale[channel]);
      let channel_shift = f32(bias[channel]) - sum_final * channel_scale;
      output[workgroup_index] = vec2f(channel_scale, channel_shift);
    }
  }`};return e.compute({name:"InstanceNormComputeChannelScaleShift",shaderCache:{hint:`${u};${o};${g}`,inputDependencies:I},getRunData:()=>({outputs:[{dims:w,dataType:1}],dispatchGroup:{x:m},programUniforms:R}),getShaderSource:T},{inputs:[t,r,i],outputs:[-1]})[0]},Yp=(e,t,r)=>{let i=t[0].dims,a=i,n=2,s=i[0],o=i[1],u=Z.sizeFromDimension(i,n),l=_t(u),c=Z.size(a)/l,m=Js(e,t[0],t[1],t[2],s,u,o,r.epsilon),g=[s,o,u/l],b=[s,o],w=["type","none"],I=R=>{let T=$("x",t[0].dataType,g.length,l),v=$("scale_shift",1,b.length,2),M=k("output",t[0].dataType,g.length,l),D=[T,v,M];return`
  ${R.registerUniform("output_size","u32").declareVariables(...D)}
  ${R.mainStart()}
  ${R.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
      let outputIndices = ${M.offsetToIndices("global_idx")};
      let batch = outputIndices[0];
      let channel = outputIndices[1];
      let scale_shift = ${v.getByIndices("vec2<u32>(batch, channel)")};
      let value = ${T.getByOffset("global_idx")} * ${M.type.value}(scale_shift.x) + ${M.type.value}(scale_shift.y);
      ${M.setByOffset("global_idx","value")};
  }`};e.compute({name:"InstanceNormalization",shaderCache:{hint:`${l}`,inputDependencies:w},getRunData:()=>({outputs:[{dims:a,dataType:t[0].dataType}],dispatchGroup:{x:Math.ceil(c/64)},programUniforms:[{type:12,data:c},...$e(g,b,g)]}),getShaderSource:I},{inputs:[t[0],m]})},Jp=(e,t,r)=>{let i=t[0].dims,a=i,n=i[0],s=i[i.length-1],o=Z.sizeFromDimension(i,1)/s,u=_t(s),l=Z.size(a)/u,c=[{type:12,data:o},{type:12,data:Math.floor(s/u)}],m=["type","type"],g=!1,b=[0,i.length-1];for(let T=0;T<i.length-2;T++)g=g||i[T+1]!==1,b.push(T+1);g=g&&i[i.length-1]!==1;let w=g?e.compute(Je(e.inputs[0],b),{inputs:[e.inputs[0]],outputs:[-1]})[0]:e.inputs[0].reshape(Array.from({length:i.length},(T,v)=>i[b[v]])),I=Js(e,w,t[1],t[2],n,o,s,r.epsilon),R=T=>{let v=Ot(t[0].dataType),M=u===1?"vec2f":`mat${u}x2f`,D=H=>{let J=H===0?"x":"y",se=u===1?"f32":`vec${u}f`;switch(u){case 1:return`${v}(${se}(scale.${J}))`;case 2:return`vec2<${v}>(${se}(scale[0].${J}, scale[1].${J}))`;case 4:return`vec4<${v}>(${se}(scale[0].${J}, scale[1].${J}, scale[2].${J}, scale[3].${J}))`;default:throw new Error(`Not supported compoents ${u}`)}},P=$("input",t[0].dataType,t[0].dims,u),V=k("output",t[0].dataType,a,u);return`
  @group(0) @binding(0) var<storage, read> input : array<${P.type.storage}>;
  @group(0) @binding(1) var<storage, read> scale_input : array<${M}>;
  @group(0) @binding(2) var<storage, read_write> output : array<${V.type.storage}>;
  struct Uniforms {H: u32, C : u32};
  @group(0) @binding(3) var<uniform> uniforms: Uniforms;

  ${T.mainStart()}
    let current_image_number = global_idx / (uniforms.C * uniforms.H);
    let current_channel_number = global_idx % uniforms.C;

    let scale_offset = current_image_number * uniforms.C + current_channel_number;
    let scale = scale_input[scale_offset];
    output[global_idx] = fma(input[global_idx], ${D(0)}, ${D(1)});
  }`};e.compute({name:"InstanceNormalizationNHWC",shaderCache:{hint:`${u}`,inputDependencies:m},getRunData:()=>({outputs:[{dims:a,dataType:t[0].dataType}],dispatchGroup:{x:Math.ceil(l/64)},programUniforms:c}),getShaderSource:R},{inputs:[t[0],I]})},ec=(e,t)=>{t.format==="NHWC"?Jp(e,e.inputs,t):Yp(e,e.inputs,t)}}),tc,rc,ic,bg=x(()=>{"use strict";Ce(),Me(),X(),tc=e=>{if(!e||e.length<2)throw new Error("layerNorm requires at least 2 inputs.")},rc=(e,t,r)=>{let i=t.simplified,a=e[0].dims,n=e[1],s=!i&&e[2],o=a,u=Z.normalizeAxis(t.axis,a.length),l=Z.sizeToDimension(a,u),c=Z.sizeFromDimension(a,u),m=Z.size(n.dims),g=s?Z.size(s.dims):0;if(m!==c||s&&g!==c)throw new Error(`Size of X.shape()[axis:] == ${c}.
       Size of scale and bias (if provided) must match this.
       Got scale size of ${m} and bias size of ${g}`);let b=[];for(let P=0;P<a.length;++P)P<u?b.push(a[P]):b.push(1);let w=_t(c),I=["type","type"],R=[{type:12,data:l},{type:1,data:c},{type:12,data:Math.floor(c/w)},{type:1,data:t.epsilon}];s&&I.push("type");let T=r>1,v=r>2,M=P=>{let V=Ot(e[0].dataType),H=[$("x",e[0].dataType,e[0].dims,w),$("scale",n.dataType,n.dims,w)];s&&H.push($("bias",s.dataType,s.dims,w)),H.push(k("output",e[0].dataType,o,w)),T&&H.push(k("mean_data_output",1,b)),v&&H.push(k("inv_std_output",1,b));let J=[{name:"norm_count",type:"u32"},{name:"norm_size",type:"f32"},{name:"norm_size_vectorized",type:"u32"},{name:"epsilon",type:"f32"}];return`
  ${P.registerUniforms(J).declareVariables(...H)}
  ${P.mainStart()}
    ${P.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.norm_count")}
    let offset = global_idx * uniforms.norm_size_vectorized;
    var mean_vector = ${Ua("f32",w)};
    var mean_square_vector = ${Ua("f32",w)};

    for (var h: u32 = 0u; h < uniforms.norm_size_vectorized; h++) {
      let value = ${_i(V,w,"x[h + offset]")};
      mean_vector += value;
      mean_square_vector += value * value;
    }
    let mean = ${f("mean_vector",w)} / uniforms.norm_size;
    let inv_std_dev = inverseSqrt(${f("mean_square_vector",w)} / uniforms.norm_size ${i?"":"- mean * mean"} + uniforms.epsilon);

    for (var j: u32 = 0; j < uniforms.norm_size_vectorized; j++) {
      let f32input = ${_i(V,w,"x[j + offset]")};
      let f32scale = ${_i(V,w,"scale[j]")};
      output[j + offset] = ${H[0].type.value}((f32input ${i?"":"- mean"}) * inv_std_dev * f32scale
        ${s?`+ ${_i(V,w,"bias[j]")}`:""}
      );
    }

    ${T?"mean_data_output[global_idx] = mean":""};
    ${v?"inv_std_output[global_idx] = inv_std_dev":""};
  }`},D=[{dims:o,dataType:e[0].dataType}];return T&&D.push({dims:b,dataType:1}),v&&D.push({dims:b,dataType:1}),{name:"LayerNormalization",shaderCache:{hint:`${w};${r};${i}`,inputDependencies:I},getRunData:()=>({outputs:D,dispatchGroup:{x:Math.ceil(l/64)},programUniforms:R}),getShaderSource:M}},ic=(e,t)=>{tc(e.inputs),e.compute(rc(e.inputs,t,e.outputCount))}}),ac,nc,_g=x(()=>{"use strict";Me(),Cs(),Bs(),ac=e=>{if(!e||e.length!==2)throw new Error("MatMul requires 2 inputs.");if(e[0].dims[e[0].dims.length-1]!==e[1].dims[e[1].dims.length-2])throw new Error("shared dimension does not match.")},nc=e=>{ac(e.inputs);let t=xr.calcShape(e.inputs[0].dims,e.inputs[1].dims,!0);if(!t)throw new Error("Can't use matmul on the given tensors");let r=t[t.length-1],i=e.inputs[0].dims[e.inputs[0].dims.length-1];if(r<8&&i<8)e.compute(As(e.inputs,{activation:""},t));else{let a=t[t.length-2],n=Z.size(e.inputs[0].dims.slice(0,-2)),s=Z.size(e.inputs[1].dims.slice(0,-2));if(n!==1&&a===1&&s===1){let o=e.inputs[0].reshape([1,n,i]),u=e.inputs[1].reshape([1,i,r]),l=[1,n,r],c=[o,u];e.compute(Xn(c,{activation:""},t,l),{inputs:c})}else e.compute(Xn(e.inputs,{activation:""},t))}}}),sc,oc,uc,lc,dc,vg=x(()=>{"use strict";Ce(),Me(),xt(),X(),sc=(e,t)=>{if(e.length<3||e.length>4)throw new Error("MatMulNBits requires 3 or 4 inputs");let r=e[0],i=r.dims.length;if(r.dims[i-1]!==t.k)throw new Error("The last dim of input shape does not match the k value");let a=Math.floor((t.k+t.blockSize-1)/t.blockSize),n=t.blockSize/8*t.bits,s=e[1];if(!Z.areEqual(s.dims,[t.n,a,n]))throw new Error("The second inputs must be 3D tensor with shape N X nBlocksPerCol X blobSize");let o=e[2].dims;if(Z.size(o)!==t.n*a)throw new Error("scales input size error.");if(e.length===4){let u=e[3].dims,l=t.n*(t.bits===8?a:Math.floor((a*t.bits+7)/8));if(Z.size(u)!==l)throw new Error("zeroPoints input size error.")}},oc=(e,t)=>{let r=e[0].dims,i=r.length,a=r[i-2],n=t.k,s=t.n,o=r.slice(0,i-2),u=Z.size(o),l=e[1].dims[2]/4,c=e[0].dataType,m=_t(t.k),g=_t(l),b=_t(s),w=o.concat([a,s]),I=a>1&&s/b%2===0?2:1,R=Z.size(w)/b/I,T=64,v=[],M=[u,a,n/m],D=Z.convertShape(e[1].dims).slice();D.splice(-1,1,l/g),v.push(...$e(M)),v.push(...$e(D)),v.push(...$e(e[2].dims)),e.length===4&&v.push(...$e(Z.convertShape(e[3].dims)));let P=[u,a,s/b];v.push(...$e(P));let V=H=>{let J=M.length,se=$("a",e[0].dataType,J,m),me=$("b",12,D.length,g),Oe=$("scales",e[2].dataType,e[2].dims.length),ve=[se,me,Oe],Ee=e.length===4?$("zero_points",12,e[3].dims.length):void 0;Ee&&ve.push(Ee);let it=P.length,ot=k("output",e[0].dataType,it,b),Le=Ot(e[0].dataType),We=(()=>{switch(m){case 1:return`array<${Le}, 8>`;case 2:return`mat4x2<${Le}>`;case 4:return`mat2x4<${Le}>`;default:throw new Error(`${m}-component is not supported.`)}})(),at=Math.floor(32/t.bits),De=Math.floor(at/8),Rt=()=>{let ze="";for(let he=0;he<De;he++){let At=he*t.bits*4,Dt=At+t.bits;ze+=`
          // reuse a data (pass ${he})
            var input_offset${he>0?he:""} = ${he===0?se.indicesToOffset(`${se.type.indices}(batch, row, word_offset)`):"input_offset"};
            var a_data${he>0?he:""}: ${We};
            for (var j${he>0?he:""}: u32 = 0; j${he>0?he:""} < ${8/m}; j${he>0?he:""}++) {
              a_data${he>0?he:""}[j${he>0?he:""}] = ${se.getByOffset(`input_offset${he>0?he:""}`)};
              input_offset${he>0?he:""}++;
            }
          `;for(let Ct=0;Ct<b*I;Ct++)ze+=`
            b_value = ${g===1?`b${Ct}_data`:`b${Ct}_data[i]`};
            ${t.bits===2?`{
              let half_word = b_value >> ${he*16}u;
              let byte_lo = half_word & 0xFFu;
              let byte_hi = (half_word >> 8u) & 0xFFu;
              let spread_word = (byte_lo & 0xFu) | ((byte_lo >> 4u) << 8u) | ((byte_hi & 0xFu) << 16u) | ((byte_hi >> 4u) << 24u);
              b_value_lower = unpack4xU8(spread_word & b_mask);
              b_value_upper = unpack4xU8((spread_word >> 2u) & b_mask);
            }`:`b_value_lower = unpack4xU8((b_value >> ${At}u) & b_mask);
            b_value_upper = unpack4xU8((b_value >> ${Dt}u) & b_mask);`}
            b_quantized_values = ${We}(${Array.from({length:4},(qr,Ir)=>`${Le}(b_value_lower[${Ir}]), ${Le}(b_value_upper[${Ir}])`).join(", ")});
            b_dequantized_values = ${m===1?`${We}(${Array.from({length:8},(qr,Ir)=>`(b_quantized_values[${Ir}] - ${Ee?`zero_point${Ct}`:"zero_point"}) * scale${Ct}`).join(", ")});`:`(b_quantized_values - ${We}(${Array(8).fill(`${Ee?`zero_point${Ct}`:"zero_point"}`).join(",")})) * scale${Ct};`};
            workgroup_shared[local_id.x * ${I} + ${Math.floor(Ct/b)}]${b>1?`[${Ct%b}]`:""} += ${Array.from({length:8/m},(qr,Ir)=>`${m===1?`a_data${he>0?he:""}[${Ir}] * b_dequantized_values[${Ir}]`:`dot(a_data${he>0?he:""}[${Ir}], b_dequantized_values[${Ir}])`}`).join(" + ")};
          `}return ze},ie=()=>{let ze=`
            var col_index = col * ${b};
            ${Ee?`
            let zero_point_values_per_byte: u32 = ${Math.floor(8/t.bits)}u;
            let zero_point_bytes_per_col = (nBlocksPerCol + zero_point_values_per_byte - 1u) / zero_point_values_per_byte;
            var zero_point_byte_count: u32;
            var zero_point_word_index: u32;
            var zero_point_byte_offset: u32;
            let zero_point_sub_offset: u32 = block % zero_point_values_per_byte;
            var zero_point_bits_offset: u32;
            var zero_point_word: u32;`:`
            // The default zero point is ${Math.pow(2,t.bits-1)} for unsigned ${t.bits}-bit quantization.
            let zero_point = ${Le}(${Math.pow(2,t.bits-1).toFixed(1)});`}
            `;for(let he=0;he<b*I;he++)ze+=`
            let scale${he} = ${Oe.getByOffset("col_index * nBlocksPerCol + block")};
            ${Ee?`
            zero_point_byte_count = col_index * zero_point_bytes_per_col + (block / zero_point_values_per_byte);
            zero_point_word_index = zero_point_byte_count >> 0x2u;
            zero_point_byte_offset = zero_point_byte_count & 0x3u;
            zero_point_bits_offset = (zero_point_byte_offset << 3) + (zero_point_sub_offset * ${t.bits}u);
            zero_point_word = ${Ee.getByOffset("zero_point_word_index")} >> zero_point_bits_offset;
            let zero_point${he} = ${Le}((zero_point_word) & ${t.bits===2?"0x3u":"0xFu"});`:""}
            col_index += 1;`;return ze},Ie=()=>{let ze=`col_index = col * ${b};`;for(let he=0;he<b*I;he++)ze+=`
            let b${he}_data = ${me.getByIndices(`${me.type.indices}(col_index, block, word)`)};
            col_index += 1;`;return ze+=`
            var b_value: u32;
            let b_mask: u32 = ${t.bits===2?"0x03030303u":"0x0F0F0F0Fu"};
            var b_value_lower: vec4<u32>;
            var b_value_upper: vec4<u32>;
            var b_quantized_values: ${We};
            var b_dequantized_values: ${We};`,ze};return`
        var<workgroup> workgroup_shared: array<${ot.type.value}, ${I*T}>;
        ${H.declareVariables(...ve,ot)}
        ${H.mainStart([T,1,1])}
          let output_indices = ${ot.offsetToIndices(`(global_idx / ${T}) * ${I}`)};
          let col = output_indices[2];
          let row = output_indices[1];
          let batch = output_indices[0];
          let nBlocksPerCol = uniforms.b_shape[1];

          for (var block = local_id.x; block < nBlocksPerCol; block += ${T}) {
            //process one block
            var word_offset: u32 = block * ${t.blockSize/m};
            ${ie()}
            for (var word: u32 = 0; word < ${l}; word += ${g}) {
              ${Ie()}
              for (var i: u32 = 0; i < ${g}; i++) {
                ${Rt()}
                word_offset += ${at/m};
              }
            }
          }
          workgroupBarrier();

          if (local_id.x < ${I}) {
            var output_value: ${ot.type.value} = ${ot.type.value}(0);
            var workgroup_shared_offset: u32 = local_id.x;
            for (var b: u32 = 0u; b < ${T}u; b++) {
              output_value += workgroup_shared[workgroup_shared_offset];
              workgroup_shared_offset += ${I};
            }
            ${ot.setByIndices(`${ot.type.indices}(batch, row, col + local_id.x)`,"output_value")};
          }
        }`};return{name:"MatMulNBits",shaderCache:{hint:`${t.blockSize};${t.bits};${m};${g};${b};${I};${T}`,inputDependencies:Array(e.length).fill("rank")},getRunData:()=>({outputs:[{dims:w,dataType:c}],dispatchGroup:{x:R},programUniforms:v}),getShaderSource:V}},uc=(e,t)=>{let r=e[0].dims,i=r.length,a=r[i-2],n=t.k,s=t.n,o=r.slice(0,i-2),u=Z.size(o),l=e[1].dims[2]/4,c=e[0].dataType,m=_t(t.k),g=_t(l),b=o.concat([a,s]),w=128,I=s%8===0?8:s%4===0?4:1,R=w/I,T=Math.floor(32/t.bits),v=R*g*T,M=v/m,D=v/t.blockSize,P=Z.size(b)/I,V=[],H=[u,a,n/m],J=Z.convertShape(e[1].dims).slice();J.splice(-1,1,l/g),V.push(...$e(H)),V.push(...$e(J)),V.push(...$e(e[2].dims)),e.length===4&&V.push(...$e(Z.convertShape(e[3].dims)));let se=[u,a,s];V.push(...$e(se));let me=Oe=>{let ve=H.length,Ee=$("a",e[0].dataType,ve,m),it=$("b",12,J.length,g),ot=$("scales",e[2].dataType,e[2].dims.length),Le=[Ee,it,ot],We=e.length===4?$("zero_points",12,e[3].dims.length):void 0;We&&Le.push(We);let at=se.length,De=k("output",e[0].dataType,at),Rt=Ot(e[0].dataType),ie=()=>{switch(m){case 1:return`
          let a_data0 = vec4<${Rt}>(sub_a[word_offset], sub_a[word_offset + 1], sub_a[word_offset + 2], sub_a[word_offset + 3]);
          let a_data1 = vec4<${Rt}>(sub_a[word_offset + 4], sub_a[word_offset + 5], sub_a[word_offset + 6], sub_a[word_offset + 7]);`;case 2:return`
          let a_data0 = vec4<${Rt}>(sub_a[word_offset], sub_a[word_offset + 1]);
          let a_data1 = vec4<${Rt}>(sub_a[word_offset + 2], sub_a[word_offset + 3]);`;case 4:return`
          let a_data0 = sub_a[word_offset];
          let a_data1 = sub_a[word_offset + 1];`;default:throw new Error(`${m}-component is not supported.`)}};return`
        var<workgroup> sub_a: array<${Ee.type.value}, ${M}>;
        var<workgroup> inter_results: array<array<${De.type.value}, ${R}>, ${I}>;
        ${Oe.declareVariables(...Le,De)}
        ${Oe.mainStart([R,I,1])}
          let output_indices = ${De.offsetToIndices(`workgroup_index * ${I}`)};
          let col = output_indices[2];
          let row = output_indices[1];
          let batch = output_indices[0];
          let n_blocks_per_col = uniforms.b_shape[1];
          let num_tiles =  (n_blocks_per_col - 1) / ${D} + 1;

          // Loop over shared dimension.
          for (var tile: u32 = 0; tile < num_tiles; tile += 1) {
            let a_col_start = tile * ${M};
            // load one tile A data into shared memory.
            for (var a_offset = local_idx; a_offset < ${M}; a_offset += ${w})
            {
              let a_col = a_col_start + a_offset;
              if (a_col < uniforms.a_shape[2])
              {
                sub_a[a_offset] = ${Ee.getByIndices(`${Ee.type.indices}(batch, row, a_col)`)};
              } else {
                sub_a[a_offset] = ${Ee.type.value}(0);
              }
            }
            workgroupBarrier();

            // each thread process one block
            let b_row = col + local_id.y;
            let block = tile * ${D} + local_id.x;
            ${We?`
            let zero_point_values_per_byte: u32 = ${Math.floor(8/t.bits)}u;
            let zero_point_bytes_per_col = (n_blocks_per_col + zero_point_values_per_byte - 1u) / zero_point_values_per_byte;
            let zero_point_byte_count = b_row * zero_point_bytes_per_col + (block / zero_point_values_per_byte);
            let zero_point_word_index = zero_point_byte_count >> 0x2u;
            let zero_point_byte_offset = zero_point_byte_count & 0x3u;
            let zero_point_sub_offset: u32 = block % zero_point_values_per_byte;
            let zero_point_bits_offset = (zero_point_byte_offset << 3) + (zero_point_sub_offset * ${t.bits}u);
            let zero_point_word = ${We.getByOffset("zero_point_word_index")} >> zero_point_bits_offset;
            let zero_point = ${Rt}((zero_point_word) & ${t.bits===2?"0x3u":"0xFu"});`:`
            // The default zero point is ${Math.pow(2,t.bits-1)} for unsigned ${t.bits}-bit quantization.
            let zero_point = ${Rt}(${Math.pow(2,t.bits-1).toFixed(1)});`}
            let scale = ${ot.getByOffset("b_row * n_blocks_per_col + block")};
            let b_data = ${it.getByIndices(`${it.type.indices}(b_row, block, 0)`)};
            var word_offset = local_id.x * ${t.blockSize/m};
            for (var i: u32 = 0; i < ${g}; i++) {
              let b_value = ${g===1?"b_data":"b_data[i]"};
              ${(()=>{let Ie=Math.floor(T/8),ze="";for(let he=0;he<Ie;he++){let At=he*t.bits*4,Dt=At+t.bits;ze+=`
              ${ie()}
              {${t.bits===2?`
                let half_word = b_value >> ${he*16}u;
                let byte_lo = half_word & 0xFFu;
                let byte_hi = (half_word >> 8u) & 0xFFu;
                let spread_word = (byte_lo & 0xFu) | ((byte_lo >> 4u) << 8u) | ((byte_hi & 0xFu) << 16u) | ((byte_hi >> 4u) << 24u);
                let b_value_lower = unpack4xU8(spread_word & 0x03030303u);
                let b_value_upper = unpack4xU8((spread_word >> 2u) & 0x03030303u);`:`
                let b_value_lower = unpack4xU8((b_value >> ${At}u) & 0x0F0F0F0Fu);
                let b_value_upper = unpack4xU8((b_value >> ${Dt}u) & 0x0F0F0F0Fu);`}
                let b_quantized_values = mat2x4<${Rt}>(${Array.from({length:4},(Ct,qr)=>`${Rt}(b_value_lower[${qr}]), ${Rt}(b_value_upper[${qr}])`).join(", ")});
                let b_dequantized_values = (b_quantized_values - mat2x4<${Rt}>(${Array(8).fill("zero_point").join(",")})) * scale;
                inter_results[local_id.y][local_id.x] += ${Array.from({length:2},(Ct,qr)=>`${`dot(a_data${qr}, b_dequantized_values[${qr}])`}`).join(" + ")};
              }
              word_offset += ${8/m};`}return ze})()}
            }
            workgroupBarrier();
          }

          if (local_idx < ${I}) {
            var output_value: ${De.type.value} = ${De.type.value}(0);
            for (var b = 0u; b < ${R}; b++) {
              output_value += inter_results[local_idx][b];
            }
            if (col + local_idx < uniforms.output_shape[2])
            {
              ${De.setByIndices(`${De.type.indices}(batch, row, col + local_idx)`,"output_value")}
            }
          }
        }`};return{name:"BlockwiseMatMulNBits32",shaderCache:{hint:`${t.blockSize};${m};${g};${R};${I}`,inputDependencies:Array(e.length).fill("rank")},getRunData:()=>({outputs:[{dims:b,dataType:c}],dispatchGroup:{x:P},programUniforms:V}),getShaderSource:me}},lc=(e,t)=>{sc(e.inputs,t),t.blockSize===32&&e.adapterInfo.isVendor("intel")&&e.adapterInfo.isArchitecture("gen-12lp")?e.compute(uc(e.inputs,t)):e.compute(oc(e.inputs,t))},dc=e=>He(e)}),pc,cc,fc,hc,mc,gc,yc,wc,bc,$g=x(()=>{"use strict";Ce(),Me(),X(),pc=e=>{if(!e||e.length<1)throw new Error("Too few inputs");if(e[0].dataType!==1&&e[0].dataType!==10)throw new Error("Input type must be float or float16.");if(e.length>=2){let t=e[0].dims.length*2===e[1].dims[0];if(e.length===4&&(t=e[3].dims[0]*2===e[1].dims[0]),!t)throw new Error("The pads should be a 1D tensor of shape [2 * input_rank] or [2 * num_axes].")}},cc=(e,t,r)=>{let i="";for(let a=t-1;a>=0;--a)i+=`
            k = i32(${e.indicesGet("indices",a)}) - ${y("uniforms.pads",a,r)};
            if (k < 0) {
              break;
            }
            if (k >= i32(${y("uniforms.x_shape",a,t)})) {
              break;
            }
            offset += k * i32(${y("uniforms.x_strides",a,t)});
        `;return`
          value = ${e.type.value}(uniforms.constant_value);
          for (var i = 0; i < 1; i++) {
            var offset = 0;
            var k = 0;
            ${i}
            value = x[offset];
          }
      `},fc=(e,t,r)=>{let i="";for(let a=t-1;a>=0;--a)i+=`
                k = i32(${e.indicesGet("indices",a)}) - ${y("uniforms.pads",a,r)};
                if (k < 0) {
                  k = -k;
                }
                {
                  let _2n_1 = 2 * (i32(${y("uniforms.x_shape",a,t)}) - 1);
                  k = k % _2n_1;
                  if(k >= i32(${y("uniforms.x_shape",a,t)})) {
                    k = _2n_1 - k;
                  }
                }
                offset += k * i32(${y("uniforms.x_strides",a,t)});
            `;return`
              var offset = 0;
              var k = 0;
              ${i}
              value = x[offset];
          `},hc=(e,t,r)=>{let i="";for(let a=t-1;a>=0;--a)i+=`
                k = i32(${e.indicesGet("indices",a)}) - ${y("uniforms.pads",a,r)};
                if (k < 0) {
                  k = 0;
                }
                if (k >= i32(${y("uniforms.x_shape",a,t)})) {
                  k = i32(${y("uniforms.x_shape",a,t)}) - 1;
                }
                offset += k * i32(${y("uniforms.x_strides",a,t)});
            `;return`
              var offset = 0;
              var k = 0;
              ${i}
              value = x[offset];
          `},mc=(e,t,r)=>{let i="";for(let a=t-1;a>=0;--a)i+=`
                k = i32(${e.indicesGet("indices",a)}) - ${y("uniforms.pads",a,r)};
                if (k < 0)  {
                  k += i32(${y("uniforms.x_shape",a,t)}]);
                }
                if (k >= i32(${y("uniforms.x_shape",a,t)})) {
                  k -= i32(${y("uniforms.x_shape",a,t)});
                }
                offset += k * i32(${y("uniforms.x_strides",a,t)});
            `;return`
              var offset = 0;
              var k = 0;
              ${i}
              value = x[offset];
          `},gc=(e,t,r)=>{switch(r.mode){case 0:return cc(e,t,r.pads.length);case 1:return fc(e,t,r.pads.length);case 2:return hc(e,t,r.pads.length);case 3:return mc(e,t,r.pads.length);default:throw new Error("Invalid mode")}},yc=(e,t)=>{let r=Z.padShape(e[0].dims.slice(),t.pads),i=e[0].dims,a=Z.size(r),n=[{type:12,data:a},{type:6,data:t.pads}],s=e.length>=3&&e[2].data;t.mode===0&&n.push({type:s?e[2].dataType:1,data:t.value}),n.push(...$e(e[0].dims,r));let o=["rank"],u=l=>{let c=k("output",e[0].dataType,r.length),m=$("x",e[0].dataType,i.length),g=m.type.value,b=gc(c,i.length,t),w=[{name:"output_size",type:"u32"},{name:"pads",type:"i32",length:t.pads.length}];return t.mode===0&&w.push({name:"constant_value",type:s?g:"f32"}),`
            ${l.registerUniforms(w).declareVariables(m,c)}
            ${l.mainStart()}
            ${l.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}

            let indices = ${c.offsetToIndices("global_idx")};

            var value = ${g}(0);
            ${b}
            output[global_idx] = value;
        }`};return{name:"Pad",shaderCache:{hint:`${t.mode}${s}`,inputDependencies:o},getRunData:()=>({outputs:[{dims:r,dataType:e[0].dataType}],dispatchGroup:{x:Math.ceil(Z.size(r)/64)},programUniforms:n}),getShaderSource:u}},wc=(e,t)=>{if(e.length>1){let r=e[1].getBigInt64Array(),i=e.length>=3&&e[2].data?e[2].dataType===10?e[2].getUint16Array()[0]:e[2].getFloat32Array()[0]:0,a=e[0].dims.length,n=new Int32Array(2*a).fill(0);if(e.length>=4){let o=e[3].getBigInt64Array();for(let u=0;u<o.length;u++)n[Number(o[u])]=Number(r[u]),n[Number(o[u])+a]=Number(r[u+o.length])}else r.forEach((o,u)=>n[Number(u)]=Number(o));let s=[];return n.forEach(o=>s.push(o)),{mode:t.mode,value:i,pads:s}}else return t},bc=(e,t)=>{pc(e.inputs);let r=wc(e.inputs,t);e.compute(yc(e.inputs,r),{inputs:[0]})}}),kn,eo,to,ro,io,_c,vc,ao,no,$c,xc,so,Tc,Ec,oo,Sc,kc,Ic,Ac,xg=x(()=>{"use strict";kt(),Ce(),Me(),X(),kn=e=>{if(ge.webgpu.validateInputContent&&(!e||e.length!==1))throw new Error("Pool ops requires 1 input.")},eo=(e,t,r)=>{let i=t.format==="NHWC",a=e.dims.slice();i&&a.splice(1,0,a.pop());let n=Object.hasOwnProperty.call(t,"dilations"),s=t.kernelShape.slice(),o=t.strides.slice(),u=n?t.dilations.slice():[],l=t.pads.slice();Tr.adjustPoolAttributes(r,a,s,o,u,l);let c=Tr.computePoolOutputShape(r,a,o,u,s,l,t.autoPad,t.ceilMode),m=Object.assign({},t);n?Object.assign(m,{kernelShape:s,strides:o,pads:l,dilations:u,cacheKey:t.cacheKey}):Object.assign(m,{kernelShape:s,strides:o,pads:l,cacheKey:t.cacheKey});let g=c.slice();return g.push(g.splice(1,1)[0]),[m,i?g:c]},to=(e,t)=>{let r=t.format==="NHWC",i=Z.size(e),a=Z.size(t.kernelShape),n=[{type:12,data:i},{type:12,data:a}],s=[{name:"outputSize",type:"u32"},{name:"kernelSize",type:"u32"}];if(t.kernelShape.length<=2){let o=t.kernelShape[t.kernelShape.length-1],u=t.strides[t.strides.length-1],l=t.pads[t.pads.length/2-1],c=t.pads[t.pads.length-1],m=!!(l+c);n.push({type:12,data:o},{type:12,data:u},{type:12,data:l},{type:12,data:c}),s.push({name:"kw",type:"u32"},{name:"sw",type:"u32"},{name:"pwStart",type:"u32"},{name:"pwEnd",type:"u32"});let g=!1;if(t.kernelShape.length===2){let b=t.kernelShape[t.kernelShape.length-2],w=t.strides[t.strides.length-2],I=t.pads[t.pads.length/2-2],R=t.pads[t.pads.length-2];g=!!(I+R),n.push({type:12,data:b},{type:12,data:w},{type:12,data:I},{type:12,data:R}),s.push({name:"kh",type:"u32"},{name:"sh",type:"u32"},{name:"phStart",type:"u32"},{name:"phEnd",type:"u32"})}return[n,s,!0,m,g]}else{if(r)throw new Error("Pooling with kernelShape.length > 2 is not supported for NHWC format.");let o=Z.computeStrides(t.kernelShape);n.push({type:12,data:o},{type:12,data:t.pads},{type:12,data:t.strides}),s.push({name:"kernelStrides",type:"u32",length:o.length},{name:"pads",type:"u32",length:t.pads.length},{name:"strides",type:"u32",length:t.strides.length});let u=t.pads.reduce((l,c)=>l+c);return[n,s,!!u,!1,!1]}},ro=(e,t,r,i,a,n,s,o,u,l,c,m)=>{let g=a.format==="NHWC",b=t.type.value,w=k("output",t.type.tensor,i);if(a.kernelShape.length<=2){let I="",R="",T="",v=r-(g?2:1);if(c?I=`
                for (var i: u32 = 0u; i < uniforms.kw; i++) {
                  xIndices[${v}] = indices[${v}] * uniforms.sw - uniforms.pwStart + i;
                  if (xIndices[${v}] < 0 || xIndices[${v}]
                      >= uniforms.x_shape[${v}]) {
                    pad++;
                    continue;
                  }
                  let x_val = x[${t.indicesToOffset("xIndices")}];
                  ${n}
                }`:I=`
                for (var i: u32 = 0u; i < uniforms.kw; i++) {
                  xIndices[${v}] = indices[${v}] * uniforms.sw - uniforms.pwStart + i;
                  let x_val = x[${t.indicesToOffset("xIndices")}];
                  ${n}
                }`,a.kernelShape.length===2){let M=r-(g?3:2);m?R=`
                for (var j: u32 = 0u; j < uniforms.kh; j++) {
                  xIndices[${M}] = indices[${M}] * uniforms.sh - uniforms.phStart + j;
                  if (xIndices[${M}] < 0 || xIndices[${M}] >= uniforms.x_shape[${M}]) {
                    pad += i32(uniforms.kw);
                    continue;
                  }
              `:R=`
                for (var j: u32 = 0u; j < uniforms.kh; j++) {
                  xIndices[${M}] = indices[${M}] * uniforms.sh - uniforms.phStart + j;
                `,T=`
              }
            `}return`
            ${e.registerUniforms(u).declareVariables(t,w)}

            ${e.mainStart()}
              ${e.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}

              let indices = ${w.offsetToIndices("global_idx")};
              var xIndices = ${w.offsetToIndices("global_idx")};

              var value = ${b}(${o});
              var pad = 0;
              ${R}
              ${I}
              ${T}
              ${s}

              output[global_idx] = value;
            }`}else{if(g)throw new Error("Pooling with kernelShape.length > 2 is not supported for NHWC format.");let I=a.kernelShape.length,R=a.pads.length,T="";return l?T=`
                if (xIndices[j] >= uniforms.x_shape[j]) {
                  pad++;
                  isPad = true;
                  break;
                }
              }
              if (!isPad) {
                let x_val = x[${t.indicesToOffset("xIndices")}];
                ${n}
              }`:T=`
              }
              let x_val = x[${t.indicesToOffset("xIndices")}];
              ${n}
            `,`
            ${e.registerUniforms(u).declareVariables(t,w)}

            ${e.mainStart()}
              ${e.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}
              let indices = ${w.offsetToIndices("global_idx")};
              var xIndices = ${w.offsetToIndices("global_idx")};

              var offsets: array<u32, ${I}>;

              var value = ${b}(${o});
              var pad = 0;
              var isPad = false;

              for (var i: u32 = 0u; i < uniforms.kernelSize; i++) {
                var offset = i;
                for (var j = 0u; j < ${I-1}u; j++) {
                  offsets[j] = offset / ${y("uniforms.kernelStrides","j",I)};
                  offset -= offsets[j] * ${y("uniforms.kernelStrides","j",I)};
                }
                offsets[${I-1}] = offset;

                isPad = false;
                for (var j = ${r-I}u; j < ${r}u; j++) {
                  xIndices[j] = indices[j] * ${y("uniforms.strides",`j - ${r-I}u`,I)}
                    + offsets[j - ${r-I}u] - ${y("uniforms.pads","j - 2u",R)};
                  ${T}
              }
              ${s}

              output[global_idx] = value;
            }`}},io=e=>`${e.format};${e.ceilMode};${e.autoPad};${e.kernelShape.length}`,_c=e=>`${io(e)};${e.countIncludePad}`,vc=e=>`${io(e)};${e.storageOrder};${e.dilations}`,ao=e=>({format:e.format,autoPad:["NOTSET","VALID","SAME_UPPER","SAME_LOWER"][e.auto_pad],ceilMode:e.ceil_mode,kernelShape:e.kernel_shape,strides:e.strides,pads:e.pads}),no=(e,t,r,i)=>{let[a,n]=eo(t,i,r),s=$("x",t.dataType,t.dims.length),o=s.type.value,u="value += x_val;",l="";a.countIncludePad?l+=`value /= ${o}(uniforms.kernelSize);`:l+=`value /= ${o}(i32(uniforms.kernelSize) - pad);`;let[c,m,g,b,w]=to(n,a);c.push(...$e(t.dims,n));let I=["rank"];return{name:e,shaderCache:{hint:`${i.cacheKey};${g};${b};${w}`,inputDependencies:I},getRunData:()=>({outputs:[{dims:n,dataType:t.dataType}],dispatchGroup:{x:Math.ceil(Z.size(n)/64)},programUniforms:c}),getShaderSource:R=>ro(R,s,t.dims.length,n.length,a,u,l,0,m,g,b,w)}},$c=e=>{let t=e.count_include_pad!==0,r=ao(e);if(r.ceilMode!==0)throw new Error("ceil_mode output-shape is computed, but ceil_mode kernel execution (padding/divisor) is not yet implemented in the WebGPU AveragePool kernel");let i={countIncludePad:t,...r,cacheKey:""};return{...i,cacheKey:_c(i)}},xc=(e,t)=>{kn(e.inputs),e.compute(no("AveragePool",e.inputs[0],!1,t))},so={autoPad:"",ceilMode:0,countIncludePad:!1,kernelShape:[],strides:[],pads:[],storageOrder:0,dilations:[]},Tc=e=>{let t=e.format;return{format:t,...so,cacheKey:t}},Ec=(e,t)=>{kn(e.inputs),e.compute(no("GlobalAveragePool",e.inputs[0],!0,t))},oo=(e,t,r,i)=>{let[a,n]=eo(t,i,r),s=`
      value = max(x_val, value);
    `,o="",u=$("x",t.dataType,t.dims.length),l=["rank"],[c,m,g,b,w]=to(n,a);return c.push(...$e(t.dims,n)),{name:e,shaderCache:{hint:`${i.cacheKey};${g};${b};${w}`,inputDependencies:l},getRunData:()=>({outputs:[{dims:n,dataType:t.dataType}],dispatchGroup:{x:Math.ceil(Z.size(n)/64)},programUniforms:c}),getShaderSource:I=>ro(I,u,t.dims.length,n.length,a,s,o,t.dataType===10?-65504:-1e5,m,g,b,w)}},Sc=(e,t)=>{kn(e.inputs),e.compute(oo("MaxPool",e.inputs[0],!1,t))},kc=e=>{let t=e.storage_order,r=e.dilations,i=ao(e);if(t!==0)throw new Error("column major storage order is not yet supported for MaxPool");if(i.ceilMode!==0)throw new Error("ceil_mode output-shape is computed, but ceil_mode kernel execution (padding) is not yet implemented in the WebGPU MaxPool kernel");let a={storageOrder:t,dilations:r,...i,cacheKey:""};return{...a,cacheKey:vc(a)}},Ic=e=>{let t=e.format;return{format:t,...so,cacheKey:t}},Ac=(e,t)=>{kn(e.inputs),e.compute(oo("GlobalMaxPool",e.inputs[0],!0,t))}}),Cc,Oc,zc,Rc,Tg=x(()=>{"use strict";Ce(),Me(),xt(),X(),Cc=(e,t)=>{if(e.length<2||e.length>3)throw new Error("DequantizeLinear requires 2 or 3 inputs.");if(e.length===3&&e[1].dims===e[2].dims)throw new Error("x-scale and x-zero-point must have the same shape.");if(e.length===3&&e[0].dataType!==e[2].dataType)throw new Error("x and x-zero-point must have the same data type.");if(e[1].dims.length!==0&&e[1].dims.length!==1&&e[1].dims.length!==e[0].dims.length)throw new Error("scale input must be a scalar, a 1D tensor, or have the same rank as the input tensor.");if(e.length>2){if(e[0].dataType!==e[2].dataType)throw new Error("x and x-zero-point must have the same data type.");if(e[1].dims.length!==e[2].dims.length)throw new Error("scale and zero-point inputs must have the same rank.");if(!e[1].dims.map((r,i)=>r===e[2].dims[i]).reduce((r,i)=>r&&i,!0))throw new Error("scale and zero-point inputs must have the same shape.")}if(t.blockSize>0){if(e[1].dims.length===0||e[1].dims.length===1&&e[1].dims[0]===1)throw new Error("blockSize must be set only for block quantization.");if(!e[1].dims.map((a,n)=>n===t.axis||a===e[0].dims[n]).reduce((a,n)=>a&&n,!0))throw new Error("For block qunatization, scale input shape to match the input shape except for the axis");if(e[1].dims.length!==e[0].dims.length)throw new Error("For block qunatization the scale input rank must be the same as the x rank.");let r=e[0].dims[t.axis],i=e[1].dims[t.axis];if(t.blockSize<Math.ceil(r/i)||t.blockSize>Math.ceil(r/(i-1)-1))throw new Error("blockSize must be with in the range [ceil(dI / Si), ceil(dI / (Si - 1) - 1)].")}},Oc=(e,t)=>{let r=Z.normalizeAxis(t.axis,e[0].dims.length),i=e[0].dataType,a=i===3,n=e[0].dims,s=e[1].dataType,o=Z.size(n),u=i===3||i===2,l=u?[Math.ceil(Z.size(e[0].dims)/4)]:e[0].dims,c=e[1].dims,m=e.length>2?e[2]:void 0,g=m?u?[Math.ceil(Z.size(m.dims)/4)]:m.dims:void 0,b=c.length===0||c.length===1&&c[0]===1,w=b===!1&&c.length===1,I=_t(o),R=b&&(!u||I===4),T=R?I:1,v=R&&!u?I:1,M=$("input",u?12:i,l.length,v),D=$("scale",s,c.length),P=m?$("zero_point",u?12:i,g.length):void 0,V=k("output",s,n.length,T),H=[M,D];P&&H.push(P);let J=[l,c];m&&J.push(g);let se=[{type:12,data:o/T},{type:12,data:r},{type:12,data:t.blockSize},...$e(...J,n)],me=Oe=>{let ve=[{name:"output_size",type:"u32"},{name:"axis",type:"u32"},{name:"block_size",type:"u32"}];return`
      ${Oe.registerUniforms(ve).declareVariables(...H,V)}
      ${Oe.mainStart()}
          ${Oe.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
          let output_indices = ${V.offsetToIndices("global_idx")};

          // Set input x
          ${u?`
            let input = ${M.getByOffset("global_idx / 4")};
            let x_vec = ${a?"unpack4xI8(input)":"unpack4xU8(input)"};
            let x_value = ${T===1?"x_vec[global_idx % 4]":"x_vec"};`:`let x_value = ${M.getByOffset("global_idx")};`};

          // Set scale input
          ${b?`let scale_value= ${D.getByOffset("0")}`:w?`
            let scale_index = ${V.indicesGet("output_indices","uniforms.axis")};
            let scale_value= ${D.getByOffset("scale_index")};`:`
            var scale_indices: ${D.type.indices} = output_indices;
            let index = ${D.indicesGet("scale_indices","uniforms.axis")} / uniforms.block_size;
            ${D.indicesSet("scale_indices","uniforms.axis","index")};
            let scale_value= ${D.getByIndices("scale_indices")};`};

          // Set zero-point input
          ${P?b?u?`
                let zero_point_input = ${P.getByOffset("0")};
                let zero_point_vec =  ${a?"unpack4xI8(zero_point_input)":"unpack4xU8(zero_point_input)"};
                let zero_point_value= zero_point_vec[0]`:`let zero_point_value = ${P.getByOffset("0")}`:w?u?`
                let zero_point_index = ${V.indicesGet("output_indices","uniforms.axis")};
                let zero_point_input = ${P.getByOffset("zero_point_index / 4")};
                let zero_point_vec =  ${a?"unpack4xI8(zero_point_input)":"unpack4xU8(zero_point_input)"};
                let zero_point_value = zero_point_vec[zero_point_index % 4]`:`
                let zero_point_index = ${V.indicesGet("output_indices","uniforms.axis")};
                let zero_point_value = ${P.getByOffset("zero_point_index")};`:u?`
                let zero_point_offset = ${D.indicesToOffset("scale_indices")};
                let zero_point_input = ${P.getByOffset("zero_point_offset / 4")};
                let zero_point_vec = ${a?"unpack4xI8(zero_point_input)":"unpack4xU8(zero_point_input)"};
                let zero_point_value = zero_point_vec[zero_point_offset % 4];`:`let zero_point_value = ${P.getByIndices("scale_indices")};`:`let zero_point_value = ${u?a?"i32":"u32":M.type.value}(0);`};
      // Compute and write output
      ${V.setByOffset("global_idx",`${V.type.value}(x_value - zero_point_value) * scale_value`)};
      }`};return{name:"DequantizeLinear",shaderCache:{hint:t.cacheKey,inputDependencies:P?["rank","rank","rank"]:["rank","rank"]},getShaderSource:me,getRunData:()=>({outputs:[{dims:n,dataType:s}],dispatchGroup:{x:Math.ceil(o/T/64),y:1,z:1},programUniforms:se})}},zc=(e,t)=>{Cc(e.inputs,t),e.compute(Oc(e.inputs,t))},Rc=e=>He({axis:e.axis,blockSize:e.blockSize})}),Bc,Mc,Dc,Eg=x(()=>{"use strict";kt(),Ce(),X(),Bc=(e,t,r)=>{let i=e===t,a=e<t&&r<0,n=e>t&&r>0;if(i||a||n)throw new Error("Range these inputs' contents are invalid.")},Mc=(e,t,r,i)=>{let a=Math.abs(Math.ceil((t-e)/r)),n=[a],s=a,o=[{type:12,data:s},{type:i,data:e},{type:i,data:r},...$e(n)],u=l=>{let c=k("output",i,n.length),m=c.type.value,g=[{name:"outputSize",type:"u32"},{name:"start",type:m},{name:"delta",type:m}];return`
        ${l.registerUniforms(g).declareVariables(c)}
        ${l.mainStart()}
        ${l.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}
        output[global_idx] = uniforms.start + ${m}(global_idx) * uniforms.delta;
      }`};return{name:"Range",shaderCache:{hint:`${i}`},getShaderSource:u,getRunData:()=>({outputs:[{dims:n,dataType:i}],dispatchGroup:{x:Math.ceil(s/64)},programUniforms:o})}},Dc=e=>{let t=0,r=0,i=0;e.inputs[0].dataType===6?(t=e.inputs[0].getInt32Array()[0],r=e.inputs[1].getInt32Array()[0],i=e.inputs[2].getInt32Array()[0]):e.inputs[0].dataType===1&&(t=e.inputs[0].getFloat32Array()[0],r=e.inputs[1].getFloat32Array()[0],i=e.inputs[2].getFloat32Array()[0]),ge.webgpu.validateInputContent&&Bc(t,r,i),e.compute(Mc(t,r,i,e.inputs[0].dataType),{inputs:[]})}}),Pc,Uc,Lc,Nc,Sg=x(()=>{"use strict";Ce(),Me(),xt(),X(),Pc=(e,t,r,i)=>{if(e!=="none"&&i!=="i32"&&i!=="u32"&&i!=="f32")throw new Error(`Input ${i} is not supported with reduction ${e}.`);let a=`{
                var oldValue = 0;
                loop {
                  let newValueF32 =`,n=`;
                  let newValue = bitcast<i32>(newValueF32);
                  let res = atomicCompareExchangeWeak(&${t}, oldValue, newValue);
                  if res.exchanged {
                    break;
                  }
                  oldValue = res.old_value;
                }
              }`;switch(e){case"none":return`${t}=${r};`;case"add":return i==="i32"||i==="u32"?`atomicAdd(&${t}, bitcast<${i}>(${r}));`:`
              ${a}bitcast<${i}>(oldValue) + (${r})${n}`;case"max":return i==="i32"||i==="u32"?`atomicMax(&${t}, bitcast<${i}>(${r}));`:`
                ${a}max(bitcast<f32>(oldValue), (${r}))${n}`;case"min":return i==="i32"||i==="u32"?`atomicMin(&${t}, bitcast<${i}>(${r}));`:`${a}min(bitcast<${i}>(oldValue), (${r}))${n}`;case"mul":return`${a}(bitcast<${i}>(oldValue) * (${r}))${n}`;default:throw new Error(`Reduction ${e} is not supported.`)}},Uc=(e,t)=>{let r=e[0].dims,i=e[1].dims,a=r,n=1,s=Math.ceil(Z.sizeToDimension(i,i.length-1)/n),o=i[i.length-1],u=Z.sizeFromDimension(r,o),l=[{type:12,data:s},{type:12,data:o},{type:12,data:u},...$e(e[1].dims,e[2].dims,a)],c=m=>{let g=$("indices",e[1].dataType,e[1].dims.length),b=$("updates",e[2].dataType,e[2].dims.length,n),w=t.reduction!=="none"&&t.reduction!==""?j("output",e[0].dataType,a.length):k("output",e[0].dataType,a.length,n);return`
      ${m.registerUniform("output_size","u32").registerUniform("last_index_dimension","u32").registerUniform("num_updates_elements","u32").declareVariables(g,b,w)}
      ${m.mainStart()}
        ${m.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
  var data_offset = 0u;
  let indices_start = uniforms.last_index_dimension * global_idx;
  let indices_end = indices_start + uniforms.last_index_dimension;
  for (var i = indices_start; i < indices_end; i++) {
    var index = i32(indices[i].x);
    ${e[0].dims.length===1?`
    let element_count_dim = uniforms.output_strides;
    let dim_value = uniforms.output_shape;`:`
    let element_count_dim = uniforms.output_strides[i - indices_start];
    let dim_value = uniforms.output_shape[i - indices_start];`}
    if (index >= 0) {
      if (index >= i32(dim_value)) {
        index = i32(dim_value - 1);
      }
    } else {
      if (index < -i32(dim_value)) {
        index = 0;
      } else {
        index += i32(dim_value);
      }
    }
    data_offset += u32((u32(index) * element_count_dim));
  }

  for (var i = 0u; i < uniforms.num_updates_elements; i++) {
    let value = updates[uniforms.num_updates_elements * global_idx + i];
    ${Pc(t.reduction,"output[data_offset + i]","value",w.type.value)}
  }

      }`};return{name:"ScatterND",shaderCache:{hint:`${t.cacheKey}_${t.reduction}`,inputDependencies:["rank","rank"]},getRunData:()=>({outputs:[{dims:a,dataType:e[0].dataType}],dispatchGroup:{x:Math.ceil(s/64)},programUniforms:l}),getShaderSource:c}},Lc=e=>He({reduction:e.reduction}),Nc=(e,t)=>{e.compute(Uc(e.inputs,t),{inputs:[e.inputs[1],e.inputs[2]],outputs:[]})}}),Fc,Vc,qc,uo,Gc,Wc,jc,Hc,Kc,Zc,Xc,Qc,lo,Yc,Jc,ef,tf,rf,af,nf,kg=x(()=>{"use strict";Ce(),Me(),xt(),X(),Fc=(e,t)=>{if(e.every(r=>r>0||(()=>{throw new Error("Resize requires scales input values to be positive")})),e.length>0){if(t.mode==="linear"){if(!(e.length===2||e.length===3||e.length===4&&e[0]===1&&e[1]===1||e.length===4&&e[0]===1&&e[3]===1||e.length===5&&e[0]===1&&e[1]===1))throw new Error(`For linear mode, Resize requires scales to be 2D, 3D, 4D with either two outermost or one innermost and
            one outermost scale values equal to 1, or 5D with two outermost scale values equal to 1`)}else if(t.mode==="cubic"&&!(e.length===2||e.length===4&&e[0]===1&&e[1]===1||e.length===4&&e[0]===1&&e[3]===1))throw new Error("Resize requires scales input size to be 2 or 4 for cubic mode")}},Vc=(e,t,r)=>{t.every(a=>a>=0&&a<r||(()=>{throw new Error("Resize requires axes input values to be positive and less than rank")}));let i=new Array(r).fill(1);return t.forEach((a,n)=>i[a]=e[n]),i},qc=(e,t,r,i,a,n)=>{let[s,o,u]=r>10?[1,2,3]:[-1,e.length>1?1:-1,-1],l=e[0].dims.length;if(s>0&&e.length>s&&e[s].dims.length>0)e[s].getFloat32Array().forEach(c=>n.push(c));else if(t.coordinateTransformMode==="tf_crop_and_resize")throw new Error("Resize requires RoI input to be specified when coordinateTransformMode is tfCropAndResize");if(o>0&&e.length>o&&e[o].dims.length===1&&e[o].dims[0]>0){if(e[o].getFloat32Array().forEach(c=>i.push(c)),i.length!==0&&i.length!==l&&r>=18&&i.length!==t.axes.length)throw new Error("Resize requires scales input size to be same as input rank or axes size for opset 18 and up");Fc(i,t),t.axes.length>0&&Vc(i,t.axes,l).forEach((c,m)=>i[m]=c)}if(u>0&&e.length>u&&e[u].dims.length===1&&e[u].dims[0]>0&&(e[u].getBigInt64Array().forEach(c=>a.push(Number(c))),a.length!==0&&a.length!==l&&r>=18&&a.length!==t.axes.length))throw new Error("Resize requires sizes input size to be same as input rank or axes size for opset 18 and up");if(t.axes.length>0){if(i.length!==0&&i.length!==t.axes.length)throw new Error('Resize requires "scales" input size to be of axes rank when axes attributes is specified');if(a.length!==0&&a.length!==t.axes.length)throw new Error('Resize requires "sizes" input size to be of rank axes rank when axes attributes is specified')}if(typeof i<"u"&&typeof a<"u"&&i.length>0&&a.length>l)throw new Error("Resize requires only of scales or sizes to be specified")},uo=(e,t,r,i)=>`
  // The whole part and the fractional part are calculated separately due to inaccuracy of floating
  // point division. As an example, f32(21) / f32(7) may evaluate to 2.99... instead of 3, causing an
  // offset-by-one error later in floor().
  let big = (${e}) * (${t});
  let whole = ${i}(big / (${r}));
  let fract = ${i}(big % (${r})) / ${i}(${r});
  return whole + fract;
`,Gc=(e,t)=>`fn getOriginalCoordinateFromResizedCoordinate(xResized: u32, xScale: f32, lengthResized: u32,
     lengthOriginal: u32, roiStart: f32, roiEnd: f32) -> ${t} { `+(()=>{switch(e){case"asymmetric":return`
          if (xScale < 1.0 || floor(xScale) != xScale) {
            return ${t}(xResized) / ${t}(xScale);
          } else {
            ${uo("xResized","lengthOriginal","lengthResized",t)}
          }
        `;case"pytorch_half_pixel":return`if (lengthResized > 1) {
                    return (${t}(xResized) + 0.5) / ${t}(xScale) - 0.5;
                  } else {
                    return 0.0;
                  }`;case"tf_half_pixel_for_nn":return`return (${t}(xResized) + 0.5) / ${t}(xScale);`;case"align_corners":return`if (lengthResized == 1) {
                    return 0.0;
                  } else {
                    ${uo("xResized","lengthOriginal - 1","lengthResized - 1",t)}
                  }`;case"tf_crop_and_resize":return`if (lengthResized > 1) {
                    return ${t}(roiStart) * ${t}(lengthOriginal - 1) +
                        (${t}(xResized) * ${t}(roiEnd - roiStart) * ${t}(lengthOriginal - 1)) /
                        ${t}(lengthResized - 1);
                  } else {
                    return 0.5 * ${t}(roiStart + roiEnd) * ${t}(lengthOriginal - 1);
                  }`;case"half_pixel_symmetric":return`const outputWidth = ${t}xScale * ${t}(lengthResized);
                  const adjustment = ${t}(lengthResized) / outputWidth;
                  const center = ${t}(lengthOriginal) / 2;
                  const offset = center * (1 - adjustment);
                  return offset + ((${t}(xResized) + 0.5) / ${t}(xScale)) - 0.5;`;case"half_pixel":return`return ((${t}(xResized) + 0.5) / ${t}(xScale)) - 0.5;`;default:throw new Error(`Coordinate transform mode ${e} is not supported`)}})()+"}",Wc=(e,t,r)=>`fn getNearestPixelFromOriginal(xOriginal: ${r}, isDownSample: bool) -> ${r} {`+(()=>{switch(e){case"round_prefer_ceil":return"if (fract(xOriginal) == 0.5) {             return ceil(xOriginal);           } else {             return round(xOriginal);           }";case"floor":return"return floor(xOriginal);";case"ceil":return"return ceil(xOriginal);";case"round_prefer_floor":return"if (fract(xOriginal) == 0.5) {                     return floor(xOriginal);                   } else {                     return round(xOriginal);                   }";default:if(t<11)return"if (isDownSample)                     {                       return ceil(xOriginal);                     } else {                       return xOriginal;                     }";throw new Error(`Nearest mode ${e} is not supported`)}})()+"}",jc=(e,t,r)=>{let i=new Array(r).fill(0).concat(new Array(r).fill(1)),a=e.length===0?i:e.slice();return t.length>0?(t.forEach((n,s)=>{i[n]=a[s],i[s+r]=a[t.length+s]}),i):a},Hc=(e,t,r,i)=>{let a=[];if(r.length>0)if(i.length>0){if(e.forEach(n=>a.push(n)),Math.max(...i)>e.length)throw new Error("axes is out of bound");i.forEach((n,s)=>a[n]=r[s])}else r.forEach(n=>a.push(n));else{if(t.length===0)throw new Error("Resize requires either scales or sizes.");a=e.map((n,s)=>Math.round(n*t[s]))}return a},Kc=(e,t,r)=>{let i=(()=>{switch(r.keepAspectRatioPolicy){case"not_larger":return r.axes.length>0?Math.min(...r.axes.map(n=>t[n]),Number.MAX_VALUE):Math.min(...t,Number.MAX_VALUE);case"not_smaller":return r.axes.length>0?Math.max(...r.axes.map(n=>t[n]),Number.MIN_VALUE):Math.max(...t,Number.MIN_VALUE);default:throw new Error(`Keep aspect ratio policy ${r.keepAspectRatioPolicy} is not supported`)}})();t.fill(1,0,t.length);let a=e.slice();return r.axes.length>0?(r.axes.forEach(n=>t[n]=i),r.axes.forEach(n=>a[n]=Math.round(e[n]*t[n]))):(t.fill(i,0,t.length),a.forEach((n,s)=>a[s]=Math.round(n*t[s]))),a},Zc=(e,t,r,i,a)=>`
    fn calculateOriginalIndicesFromOutputIndices(output_indices: ${e.type.indices}) -> array<${e.type.value}, ${r.length}> {
      var original_indices: array<${e.type.value}, ${r.length}>;
      for (var i:u32 = 0; i < ${r.length}; i++) {
        var output_index = ${e.indicesGet("output_indices","i")};
        var scale = ${y("uniforms.scales","i",i)};
        var roi_low = ${y("uniforms.roi","i",a)};
        var roi_hi = ${y("uniforms.roi",`i + ${t.length}`,a)};
        if (scale == 1.0) {
          original_indices[i] = ${e.type.value}(output_index);
        } else {
          var input_shape_i = ${y("uniforms.input_shape","i",t.length)};
          var output_shape_i = ${y("uniforms.output_shape","i",r.length)};
          original_indices[i] = getOriginalCoordinateFromResizedCoordinate(output_index, scale, output_shape_i,
                                                                           input_shape_i, roi_low, roi_hi);
        }
      }
      return original_indices;
    }`,Xc=(e,t,r,i,a,n,s)=>`
    fn calculateInputIndicesFromOutputIndices(output_indices: ${t.type.indices}) -> ${e.type.indices} {
      var input_indices: ${e.type.indices};
      for (var i:u32 = 0; i < ${i.length}; i++) {
        var output_index = ${t.indicesGet("output_indices","i")};
        var input_index: u32;
        var scale = ${y("uniforms.scales","i",a)};
        if (scale == 1.0) {
          input_index = output_index;
        } else {
          var roi_low = ${y("uniforms.roi","i",n)};
          var roi_hi = ${y("uniforms.roi",`i + ${r.length}`,n)};
          var input_shape_i = ${y("uniforms.input_shape","i",r.length)};
          var output_shape_i = ${y("uniforms.output_shape","i",i.length)};
          var original_idx = getOriginalCoordinateFromResizedCoordinate(output_index, scale, output_shape_i,
                                                                        input_shape_i, roi_low, roi_hi);
          if (!${s} || (original_idx >= 0 && original_idx < ${t.type.value}(input_shape_i))) {
            if (original_idx < 0) {
              input_index = 0;
            } else if (original_idx > ${t.type.value}(input_shape_i - 1)) {
              input_index = input_shape_i - 1;
            } else {
              input_index = u32(getNearestPixelFromOriginal(original_idx, scale < 1));
            }
          } else {
            input_index = u32(original_idx);
          }
        }
        ${e.indicesSet("input_indices","i","input_index")}
      }
      return input_indices;
    }`,Qc=(e,t)=>`
    fn checkInputIndices(input_indices: ${e.type.indices}) -> bool {
      for (var i:u32 = 0; i < ${t.length}; i++) {
        var input_index = ${e.indicesGet("input_indices","i")};
        if (input_index < 0 || input_index >= ${y("uniforms.input_shape","i",t.length)}) {
          return false;
        }
      }
      return true;
    }`,lo=(e,t,r,i)=>e.rank>i?`
    ${e.indicesSet("input_indices",t,"channel")};
    ${e.indicesSet("input_indices",r,"batch")};
`:"",Yc=(e,t,r,i,a)=>{let[n,s,o,u]=r.length===2?[-1,0,1,-1]:[0,2,3,1],l=e.type.value;return`
    fn getInputValue(batch: u32, channel: u32, row: u32, col: u32) -> ${l} {
      var input_indices: ${e.type.indices};
      ${e.indicesSet("input_indices",s,`max(0, min(row, ${r[s]} - 1))`)};
      ${e.indicesSet("input_indices",o,`max(0, min(col, ${r[o]} - 1))`)};
      ${lo(e,u,n,2)}
      return ${e.getByIndices("input_indices")};
    }

    fn bilinearInterpolation(output_indices: ${t.type.indices}) -> ${l} {
      var originalIndices = calculateOriginalIndicesFromOutputIndices(output_indices);
      var row:${l} = originalIndices[${s}];
      var col:${l} = originalIndices[${o}];
      ${i?`if (row < 0 || row > (${r[s]} - 1) || col < 0 || col > (${r[o]} - 1)) {
        return ${a};
      }`:""};
      row = max(0, min(row, ${r[s]} - 1));
      col = max(0, min(col, ${r[o]} - 1));
      var row1: u32 = u32(row);
      var col1: u32 = u32(col);
      var row2: u32 = u32(row + 1);
      var col2: u32 = u32(col + 1);
      var channel: u32 = ${r.length>2?`u32(originalIndices[${u}])`:"0"};
      var batch: u32 =  ${r.length>2?`u32(originalIndices[${n}])`:"0"};
      var x11: ${l} = getInputValue(batch, channel, row1, col1);
      var x12: ${l} = getInputValue(batch, channel, row1, col2);
      var x21: ${l} = getInputValue(batch, channel, row2, col1);
      var x22: ${l} = getInputValue(batch, channel, row2, col2);
      var dx1: ${l} = abs(row - ${l}(row1));
      var dx2: ${l} = abs(${l}(row2) - row);
      var dy1: ${l} = abs(col - ${l}(col1));
      var dy2: ${l} = abs(${l}(col2) - col);
      if (row1 == row2) {
        dx1 = 0.5;
        dx2 = 0.5;
      }
      if (col1 == col2) {
        dy1 = 0.5;
        dy2 = 0.5;
      }
      return (x11 * dx2 * dy2 + x12 * dx2 * dy1 + x21 * dx1 * dy2 + x22 * dx1 * dy1);
    }`},Jc=(e,t,r,i,a,n,s,o,u,l)=>{let c=r.length===2,m=!0,[g,b]=c?[0,1]:m?[2,3]:[1,2],w=e.type.value,I=R=>{let T=R===g?"row":"col";return`
      fn ${T}CubicInterpolation(input_indices: ${e.type.indices}, output_indices: ${t.type.indices}) -> ${w} {
        var output_index = ${t.indicesGet("output_indices",R)};
        var originalIdx: ${w} = getOriginalCoordinateFromResizedCoordinate(output_index, ${a[R]},
        ${i[R]}, ${r[R]}, ${n[R]}, ${n[R]} + ${r.length});
        var fractOriginalIdx: ${w} = originalIdx - floor(originalIdx);
        var coefs = getCubicInterpolationCoefs(fractOriginalIdx);

        if (${o} && (originalIdx < 0 || originalIdx > (${r[R]} - 1))) {
          return ${u};
        }
        var data: array<${w}, 4> = array<${w}, 4>(0.0, 0.0, 0.0, 0.0);
        for (var i: i32 = -1; i < 3; i++) {
          var ${T}: ${w} = originalIdx + ${w}(i);
          if (${T} < 0 || ${T} >= ${r[R]}) {
            ${l?`coefs[i + 1] = 0.0;
                        continue;`:o?`return ${u};`:`${T} = max(0, min(${T}, ${r[R]} - 1));`};
          }
        var input_indices_copy: ${e.type.indices} = input_indices;
          ${e.indicesSet("input_indices_copy",R,`u32(${T})`)};
          data[i + 1] = ${R===g?e.getByIndices("input_indices_copy"):"rowCubicInterpolation(input_indices_copy, output_indices)"};
        }
        return cubicInterpolation1D(data, coefs);
      }`};return`
    ${I(g)};
    ${I(b)};
  fn getCubicInterpolationCoefs(s: ${w}) -> array<${w}, 4> {
    var absS = abs(s);
    var coeffs: array<${w}, 4> = array<${w}, 4>(0.0, 0.0, 0.0, 0.0);
    var oneMinusAbsS: ${w} = 1.0 - absS;
    var twoMinusAbsS: ${w} = 2.0 - absS;
    var onePlusAbsS: ${w} = 1.0 + absS;
    coeffs[0] = ((${s} * onePlusAbsS - 5 * ${s}) * onePlusAbsS + 8 * ${s}) * onePlusAbsS - 4 * ${s};
    coeffs[1] = ((${s} + 2) * absS - (${s} + 3)) * absS * absS + 1;
    coeffs[2] = ((${s} + 2) * oneMinusAbsS - (${s} + 3)) * oneMinusAbsS * oneMinusAbsS + 1;
    coeffs[3] = ((${s} * twoMinusAbsS - 5 * ${s}) * twoMinusAbsS + 8 * ${s}) * twoMinusAbsS - 4 * ${s};
    return coeffs;
  }

  fn cubicInterpolation1D(x: array<${w}, 4>, coefs: array<${w}, 4>) -> ${w} {
    var coefsSum: ${w} = coefs[0] + coefs[1] + coefs[2] + coefs[3];
    return (x[0] * coefs[0] + x[1] * coefs[1]+ x[2] * coefs[2]+ x[3] * coefs[3]) / coefsSum;
  }

  fn bicubicInterpolation(output_indices: ${t.type.indices}) -> ${w} {
    var input_indices: ${e.type.indices} = output_indices;
    return colCubicInterpolation(input_indices, output_indices);
  }
    `},ef=(e,t,r,i,a)=>{let[n,s,o,u,l]=r.length===3?[-1,0,1,2,-1]:[0,2,3,4,1],c=e.type.value;return`
    fn getInputValue(batch: u32, channel: u32, depth:u32, height: u32, width: u32) -> ${c} {
      var input_indices: ${e.type.indices};
      ${e.indicesSet("input_indices",s,`max(0, min(depth, ${r[s]} - 1))`)};
      ${e.indicesSet("input_indices",o,`max(0, min(height, ${r[o]} - 1))`)};
      ${e.indicesSet("input_indices",u,`max(0, min(width, ${r[u]} - 1))`)};
      ${lo(e,l,n,3)}
      return ${e.getByIndices("input_indices")};
    }

    fn trilinearInterpolation(output_indices: ${t.type.indices}) -> ${c} {
      var originalIndices = calculateOriginalIndicesFromOutputIndices(output_indices);
      var depth:${c} = originalIndices[${s}];
      var height:${c} = originalIndices[${o}];
      var width:${c} = originalIndices[${u}];
      ${i?`if (depth < 0 || depth > (${r[s]} - 1) || height < 0 || height > (${r[o]} - 1) || width < 0 || (width > ${r[u]} - 1)) {
      return ${a};
        }`:""};

    depth = max(0, min(depth, ${r[s]} - 1));
      height = max(0, min(height, ${r[o]} - 1));
      width = max(0, min(width, ${r[u]} - 1));
      var depth1: u32 = u32(depth);
      var height1: u32 = u32(height);
      var width1: u32 = u32(width);
      var depth2: u32 = u32(depth + 1);
      var height2: u32 = u32(height + 1);
      var width2: u32 = u32(width + 1);
      var channel: u32 = ${r.length>3?`u32(originalIndices[${l}])`:"0"};
      var batch: u32 =  ${r.length>3?`u32(originalIndices[${n}])`:"0"};

      var x111: ${c} = getInputValue(batch, channel, depth1, height1, width1);
      var x112: ${c} = getInputValue(batch, channel, depth1, height1, width2);
      var x121: ${c} = getInputValue(batch, channel, depth1, height2, width1);
      var x122: ${c} = getInputValue(batch, channel, depth1, height2, width2);
      var x211: ${c} = getInputValue(batch, channel, depth2, height1, width1);
      var x212: ${c} = getInputValue(batch, channel, depth2, height1, width2);
      var x221: ${c} = getInputValue(batch, channel, depth2, height2, width1);
      var x222: ${c} = getInputValue(batch, channel, depth2, height2, width2);
      var dx1: ${c} = abs(depth - ${c}(depth1));
      var dx2: ${c} = abs(${c}(depth2) - depth);
      var dy1: ${c} = abs(height - ${c}(height1));
      var dy2: ${c} = abs(${c}(height2) - height);
      var dz1: ${c} = abs(width - ${c}(width1));
      var dz2: ${c} = abs(${c}(width2) - width);
      if (depth1 == depth2) {
        dx1 = 0.5;
        dx2 = 0.5;
      }
      if (height1 == height2) {
        dy1 = 0.5;
        dy2 = 0.5;
      }
      if (width1 == width2) {
        dz1 = 0.5;
        dz2 = 0.5;
      }
      return (x111 * dx2 * dy2 * dz2 + x112 * dx2 * dy2 * dz1 + x121 * dx2 * dy1 *dz2 + x122 * dx2 * dy1 * dz1 +
              x211 * dx1 * dy2 * dz2 + x212 * dx1 * dy2 * dz1 + x221 * dx1 * dy1 *dz2 + x222 * dx1 * dy1 * dz1);
    }`},tf=(e,t,r,i,a,n)=>{let s=e.dims,o=jc(n,t.axes,s.length),u=Hc(s,i,a,t.axes),l=i.slice();i.length===0&&(l=s.map((v,M)=>v===0?1:u[M]/v),t.keepAspectRatioPolicy!=="stretch"&&(u=Kc(s,l,t)));let c=k("output",e.dataType,u.length),m=$("input",e.dataType,s.length),g=Z.size(u),b=s.length===u.length&&s.every((v,M)=>v===u[M]),w=t.coordinateTransformMode==="tf_crop_and_resize",I=t.extrapolationValue,R=m.type.value,T=v=>`
      ${b?"":`
      ${Gc(t.coordinateTransformMode,R)};
      ${(()=>{switch(t.mode){case"nearest":return`
              ${Qc(m,s)};
              ${Wc(t.nearestMode,r,R)};
              ${Xc(m,c,s,u,l.length,o.length,w)};
              `;case"linear":return`
              ${Zc(c,s,u,l.length,o.length)};
              ${(()=>{if(s.length===2||s.length===4)return`${Yc(m,c,s,w,I)}`;if(s.length===3||s.length===5)return`${ef(m,c,s,w,I)}`;throw Error("Linear mode only supports input dims 2, 3, 4 and 5 are supported in linear mode.")})()};
            `;case"cubic":return`
            ${(()=>{if(s.length===2||s.length===4)return`${Jc(m,c,s,u,l,o,t.cubicCoeffA,w,t.extrapolationValue,t.excludeOutside)}`;throw Error("Cubic mode only supports input dims 2 and 4 are supported in linear mode.")})()};
            `;default:throw Error("Invalid resize mode")}})()};
      `}
      ${v.registerUniform("output_size","u32").registerUniform("scales","f32",l.length).registerUniform("roi","f32",o.length).declareVariables(m,c)}
      ${v.mainStart()}
        ${v.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
        ${b?"output[global_idx] = input[global_idx];":`
        let output_indices = ${c.offsetToIndices("global_idx")};
        var input_indices: ${m.type.indices};
        ${(()=>{switch(t.mode){case"nearest":return`input_indices = calculateInputIndicesFromOutputIndices(output_indices);
                if (checkInputIndices(input_indices)) {
                  output[global_idx] = ${m.getByIndices("input_indices")};
                } else {
                  output[global_idx] = ${t.extrapolationValue};
                }`;case"linear":return`output[global_idx] = ${s.length===2||s.length===4?"bilinearInterpolation":"trilinearInterpolation"}(output_indices);`;case"cubic":return"output[global_idx] = bicubicInterpolation(output_indices);";default:throw Error(`Unsupported resize mode: ${t.mode}`)}})()};
`}
      }`;return{name:"Resize",shaderCache:{hint:`${t.cacheKey}|${r}|${l.length>0?t.mode==="cubic"?l:l.length:""}|${a.length>0?a:""}|${o.length>0?o:""}|${b}|${t.mode==="nearest"?s.length:s}`,inputDependencies:["rank"]},getShaderSource:T,getRunData:()=>({outputs:[{dims:u,dataType:e.dataType}],dispatchGroup:{x:Math.ceil(g/64)},programUniforms:[{type:12,data:g},{type:1,data:l},{type:1,data:o},...$e(s,u)]})}},rf=e=>{let t=e.customDataBuffer;return new Uint32Array(t.buffer,t.byteOffset,1)[0]},af=(e,t)=>{let r=[],i=[],a=[],n=rf(e);if(t.antialias!==0)throw Error("Only default value (0) for Antialias attribute is supported");qc(e.inputs,t,n,r,i,a),e.compute(tf(e.inputs[0],t,n,r,i,a),{inputs:[0]})},nf=e=>{let t=e.antialias,r=e.axes,i=e.coordinateTransformMode,a=e.cubicCoeffA,n=e.excludeOutside!==0,s=e.extrapolationValue,o=e.keepAspectRatioPolicy,u=e.mode,l=e.nearestMode===""?"simple":e.nearestMode;return He({antialias:t,axes:r,coordinateTransformMode:i,cubicCoeffA:a,excludeOutside:n,extrapolationValue:s,keepAspectRatioPolicy:o,mode:u,nearestMode:l})}}),sf,of,uf,Ig=x(()=>{"use strict";Ce(),Me(),X(),sf=e=>{if(!e||e.length<3)throw new Error("layerNorm requires at least 3 inputs.");let t=e[0],r=e[1],i=e[2];if(t.dataType!==r.dataType||t.dataType!==i.dataType)throw new Error("All inputs must have the same data type");if(t.dims.length!==3&&t.dims.length!==2)throw new Error("Input must be 2D or 3D");if(r.dims.length!==3&&r.dims.length!==2)throw new Error("Skip must be 2D or 3D");let a=t.dims[t.dims.length-1],n=t.dims[t.dims.length-2];if(r.dims[r.dims.length-1]!==a)throw new Error("Skip must have the same hidden size as input");if(r.dims[r.dims.length-2]!==n)throw new Error("Skip must have the same sequence length as input");if(i.dims.length!==1)throw new Error("Gamma must be 1D");if(i.dims[i.dims.length-1]!==a)throw new Error("Gamma must have the same hidden size as input");if(e.length>3){let s=e[3];if(s.dims.length!==1)throw new Error("Beta must be 1D");if(s.dims[s.dims.length-1]!==a)throw new Error("Beta must have the same hidden size as input")}if(e.length>4){let s=e[4];if(s.dims.length!==1)throw new Error("Bias must be 1D");if(s.dims[s.dims.length-1]!==a)throw new Error("Bias must have the same hidden size as input")}},of=(e,t,r,i)=>{let a=t.simplified,n=e[0].dims,s=Z.size(n),o=n,u=s,l=n.slice(-1)[0],c=i?n.slice(0,-1).concat(1):[],m=!a&&e.length>3,g=e.length>4,b=i&&r>1,w=i&&r>2,I=r>3,R=64,T=_t(l),v=[{type:12,data:u},{type:12,data:T},{type:12,data:l},{type:1,data:t.epsilon}],M=P=>{let V=[{name:"output_size",type:"u32"},{name:"components",type:"u32"},{name:"hidden_size",type:"u32"},{name:"epsilon",type:"f32"}],H=[$("x",e[0].dataType,e[0].dims,T),$("skip",e[1].dataType,e[1].dims,T),$("gamma",e[2].dataType,e[2].dims,T)];m&&H.push($("beta",e[3].dataType,e[3].dims,T)),g&&H.push($("bias",e[4].dataType,e[4].dims,T)),H.push(k("output",e[0].dataType,o,T)),b&&H.push(k("mean_output",1,c)),w&&H.push(k("inv_std_output",1,c)),I&&H.push(k("input_skip_bias_sum",e[0].dataType,o,T));let J=Ot(e[0].dataType),se=Ot(1,T);return`

      ${P.registerUniforms(V).declareVariables(...H)}
      var<workgroup> sum_shared : array<${se}, ${R}>;
      var<workgroup> sum_squared_shared : array<${se}, ${R}>;

      ${P.mainStart([R,1,1])}
        let ix = local_id.x;
        let iy = global_id.x / ${R};

        let hidden_size_vectorized: u32 = uniforms.hidden_size / uniforms.components;
        var stride = hidden_size_vectorized / ${R};
        let offset = ix * stride + iy * hidden_size_vectorized;
        let offset1d = stride * ix;
        if (ix == ${R-1}) {
          stride = hidden_size_vectorized - stride * ix;
        }
        for (var i: u32 = 0; i < stride; i++) {
          let skip_value = skip[offset + i];
          let bias_value = ${g?"bias[offset1d + i]":J+"(0.0)"};
          let input_value = x[offset + i];
          let value = input_value + skip_value + bias_value;
          ${I?"input_skip_bias_sum[offset + i] = value;":""}
          output[offset + i] = value;
          let f32_value = ${_i(J,T,"value")};
          sum_shared[ix] += f32_value;
          sum_squared_shared[ix] += f32_value * f32_value;
        }
        workgroupBarrier();

        var reduce_size : u32 = ${R};
        for (var curr_size = reduce_size >> 1;  curr_size > 0; curr_size = reduce_size >> 1) {
          reduce_size = curr_size + (reduce_size & 1);
          if (ix < curr_size) {
            sum_shared[ix] += sum_shared[ix + reduce_size];
            sum_squared_shared[ix] += sum_squared_shared[ix + reduce_size];
          }
          workgroupBarrier();
        }

        let sum = sum_shared[0];
        let square_sum = sum_squared_shared[0];
        let mean = ${f("sum",T)} / f32(uniforms.hidden_size);
        let inv_std_dev = inverseSqrt(${f("square_sum",T)} / f32(uniforms.hidden_size) ${a?"":"- mean * mean"} + uniforms.epsilon);
        ${b?"mean_output[global_idx] = mean;":""}
        ${w?"inv_std_output[global_idx] = inv_std_dev;":""}

        for (var i: u32 = 0; i < stride; i++) {
          output[offset + i] = (output[offset + i] ${a?"":`- ${J}(mean)`}) *
            ${J}(inv_std_dev) * gamma[offset1d + i]
            ${m?"+ beta[offset1d + i]":""};
        }
      }`},D=[{dims:o,dataType:e[0].dataType}];return r>1&&D.push({dims:c,dataType:1}),r>2&&D.push({dims:c,dataType:1}),r>3&&D.push({dims:n,dataType:e[0].dataType}),{name:"SkipLayerNormalization",shaderCache:{hint:`${T};${b};${w};${I}`,inputDependencies:e.map((P,V)=>"type")},getShaderSource:M,getRunData:()=>({outputs:D,dispatchGroup:{x:Math.ceil(u/l)},programUniforms:v})}},uf=(e,t)=>{sf(e.inputs);let r=[0];e.outputCount>1&&r.push(-3),e.outputCount>2&&r.push(-3),e.outputCount>3&&r.push(3),e.compute(of(e.inputs,t,e.outputCount,!1),{outputs:r})}}),lf,In,df,po,pf,cf,ff,hf,Ag=x(()=>{"use strict";Ce(),Me(),xt(),X(),lf=(e,t)=>{if(!e||e.length<1)throw new Error("too few inputs");if(t.axes.length!==0){if(t.axes.length!==t.starts.length||t.axes.length!==t.ends.length)throw new Error("axes, starts and ends must have the same length")}else if(t.starts.length!==t.ends.length)throw new Error("starts and ends must have the same length");e.slice(1).forEach((r,i)=>{if(e[i+1].dataType!==6&&e[i+1].dataType!==7)throw new Error(`Input ${i} must be an array of int32 or int64`)})},In=(e,t)=>{let r=[];if(e.length>t)if(e[t].dataType===7)e[t].getBigInt64Array().forEach(i=>r.push(Number(i)));else if(e[t].dataType===6)e[t].getInt32Array().forEach(i=>r.push(Number(i)));else throw new Error(`Input ${t} must be an array of int32 or int64`);return r},df=(e,t)=>{if(e.length>1){let r=In(e,1),i=In(e,2),a=In(e,3);return a.length===0&&(a=[...Array(e[0].dims.length).keys()]),He({starts:r,ends:i,axes:a})}else return t},po=(e,t,r,i,a)=>{let n=e;return e<0&&(n+=r[i[t]]),a[t]<0?Math.max(0,Math.min(n,r[i[t]]-1)):Math.max(0,Math.min(n,r[i[t]]))},pf=(e,t,r)=>`fn calculateInputIndices(output_indices: ${t.type.indices}) -> ${e.type.indices} {
          var input_indices: ${e.type.indices};
          var carry = 0u;
          for (var i = ${r.length-1}; i >= 0; i--) {
            let input_shape_i = ${y("uniforms.input_shape","i",r.length)};
            let steps_i = ${y("uniforms.steps","i",r.length)};
            let signs_i = ${y("uniforms.signs","i",r.length)};
            let starts_i = ${y("uniforms.starts","i",r.length)};
            var output_index = ${t.indicesGet("output_indices","i")};
            var input_index = output_index * steps_i + starts_i + carry;
            carry = input_index / input_shape_i;
            input_index = input_index % input_shape_i;
            if (signs_i < 0) {
              input_index = input_shape_i - input_index - 1u + starts_i;
            }
            ${e.indicesSet("input_indices","i","input_index")};
          }
          return input_indices;
      }`,cf=(e,t)=>{let r=e[0].dims,i=Z.size(r),a=t.axes.length>0?Z.normalizeAxes(t.axes,r.length):[...Array(r.length).keys()],n=In(e,4);n.forEach(T=>T!==0||(()=>{throw new Error("step cannot be 0")})),n.length===0&&(n=Array(a.length).fill(1));let s=t.starts.map((T,v)=>po(T,v,r,a,n)),o=t.ends.map((T,v)=>po(T,v,r,a,n));if(a.length!==s.length||a.length!==o.length)throw new Error("start, ends and axes should have the same number of elements");if(a.length!==r.length)for(let T=0;T<r.length;++T)a.includes(T)||(s.splice(T,0,0),o.splice(T,0,r[T]),n.splice(T,0,1));let u=n.map(T=>Math.sign(T));n.forEach((T,v,M)=>{if(T<0){let D=(o[v]-s[v])/T,P=s[v],V=P+D*n[v];s[v]=V,o[v]=P,M[v]=-T}});let l=r.slice(0);a.forEach((T,v)=>{l[T]=Math.ceil((o[T]-s[T])/n[T])});let c={dims:l,dataType:e[0].dataType},m=k("output",e[0].dataType,l.length),g=$("input",e[0].dataType,e[0].dims.length),b=Z.size(l),w=[{name:"outputSize",type:"u32"},{name:"starts",type:"u32",length:s.length},{name:"signs",type:"i32",length:u.length},{name:"steps",type:"u32",length:n.length}],I=[{type:12,data:b},{type:12,data:s},{type:6,data:u},{type:12,data:n},...$e(e[0].dims,l)],R=T=>`
      ${T.registerUniforms(w).declareVariables(g,m)}
        ${pf(g,m,r)}
        ${T.mainStart()}
          ${T.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.outputSize")}
          let output_indices = ${m.offsetToIndices("global_idx")};
          let input_indices = calculateInputIndices(output_indices);
          ${m.setByOffset("global_idx",g.getByIndices("input_indices"))}
      }`;return{name:"Slice",shaderCache:{hint:`${u.length}_${s.length}_${n.length}`,inputDependencies:["rank"]},getShaderSource:R,getRunData:()=>({outputs:[c],dispatchGroup:{x:Math.ceil(i/64)},programUniforms:I})}},ff=(e,t)=>{lf(e.inputs,t);let r=df(e.inputs,t);e.compute(cf(e.inputs,r),{inputs:[0]})},hf=e=>{let t=e.starts,r=e.ends,i=e.axes;return He({starts:t,ends:r,axes:i})}}),mf,gf,yf,wf,Cg=x(()=>{"use strict";Ce(),Me(),xt(),st(),X(),mf=e=>{if(!e||e.length!==1)throw new Error("Softmax op requires 1 input.")},gf=(e,t)=>{let r=e.inputs[0],i=r.dims,a=Z.size(i),n=i.length,s=Z.normalizeAxis(t.axis,n),o=s<i.length-1,u,l=[];o?(l=Array.from({length:n},(H,J)=>J),l[s]=n-1,l[n-1]=s,u=e.compute(Je(r,l),{inputs:[r],outputs:[-1]})[0]):u=r;let c=u.dims,m=c[n-1],g=a/m,b=_t(m),w=m/b,I=64;g===1&&(I=256);let R=(H,J)=>J===4?`max(max(${H}.x, ${H}.y), max(${H}.z, ${H}.w))`:J===2?`max(${H}.x, ${H}.y)`:J===3?`max(max(${H}.x, ${H}.y), ${H}.z)`:H,T=$("x",u.dataType,u.dims,b),v=k("result",u.dataType,u.dims,b),M=T.type.value,D=Ot(u.dataType)==="f32"?`var threadMax = ${M}(-3.4028234663852886e+38f);`:`var threadMax = ${M}(-65504.0h);`,P=H=>`
      var<workgroup> rowMaxShared : ${M};
      var<workgroup> rowSumShared : ${M};
      var<workgroup> threadShared : array<${M}, ${I}>;

      fn getValue(row: i32, col: i32, row_stride: i32) -> ${M} {
        let index = row * row_stride + col;
        return x[index];
      }

      fn setValue(row: i32, col: i32, row_stride: i32, value: ${M}) {
        let index = row * row_stride + col;
        result[index] = value;
      }
      ${H.registerUniform("packedCols","i32").declareVariables(T,v)}
      ${H.mainStart(I)}
        let gindex = i32(global_idx);
        let lindex = i32(local_idx);
        const wg = ${I};
        let row = gindex / wg;
        let cols = uniforms.packedCols;
        let row_stride : i32 = uniforms.packedCols;

        // find the rows max
        ${D}
        for (var col = lindex; col < cols; col += wg) {
          let value = getValue(row, col, row_stride);
          threadMax = max(threadMax, value);
        }
        if (lindex < cols) {
          threadShared[lindex] = threadMax;
        }
        workgroupBarrier();

        var reduceSize = min(cols, wg);
        for (var currSize = reduceSize >> 1;  currSize > 0; currSize = reduceSize >> 1) {
          reduceSize = currSize + (reduceSize & 1);
          if (lindex < currSize) {
            threadShared[lindex] = max(threadShared[lindex], threadShared[lindex + reduceSize]);
          }
          workgroupBarrier();
        }
        if (lindex == 0) {
          rowMaxShared = ${M}(${R("threadShared[0]",b)});
        }
        workgroupBarrier();

        // find the rows sum
        var threadSum = ${M}(0.0);
        for (var col = lindex; col < cols; col += wg) {
          let subExp = exp(getValue(row, col, row_stride) - rowMaxShared);
          threadSum += subExp;
        }
        threadShared[lindex] = threadSum;
        workgroupBarrier();

        for (var currSize = wg >> 1;  currSize > 0; currSize = currSize >> 1) {
          if (lindex < currSize) {
            threadShared[lindex] = threadShared[lindex] + threadShared[lindex + currSize];
          }
          workgroupBarrier();
        }
        if (lindex == 0) {
          rowSumShared = ${M}(${f("threadShared[0]",b)});
        }
        workgroupBarrier();

        // calculate final value for each element in the row
        for (var col = lindex; col < cols; col += wg) {
          var value = exp(getValue(row, col, row_stride) - rowMaxShared) / rowSumShared;
          // max operation protects against NaN since all values should be >=0
          value = max(value, ${M}(0.0));
          setValue(row, col, row_stride, value);
        }
      }`,V=e.compute({name:"Softmax",shaderCache:{hint:`${b};${I}`,inputDependencies:["type"]},getRunData:()=>({outputs:[{dims:c,dataType:u.dataType}],dispatchGroup:{x:g},programUniforms:[{type:6,data:w}]}),getShaderSource:P},{inputs:[u],outputs:[o?-1:0]})[0];o&&e.compute(Je(V,l),{inputs:[V]})},yf=(e,t)=>{mf(e.inputs),gf(e,t)},wf=e=>He({axis:e.axis})}),co,bf,_f,vf,$f,Og=x(()=>{"use strict";Ce(),Me(),X(),co=e=>Array.from(e.getBigInt64Array(),Number),bf=e=>{if(!e||e.length!==2)throw new Error("Tile requires 2 inputs.");if(e[0].dataType!==1&&e[0].dataType!==10&&e[0].dataType!==6&&e[0].dataType!==12)throw new Error("Tile only support float, float16, int32, and uint32 data types");if(e[1].dataType!==7)throw new Error("Tile `repeats` input should be of int64 data type");if(e[1].dims.length!==1)throw new Error("Tile `repeats` input should be 1-D");if(co(e[1]).length!==e[0].dims.length)throw new Error("Tile `repeats` input should have same number of elements as rank of input data tensor")},_f=(e,t)=>{let r=[];for(let i=0;i<e.length;++i)r.push(e[i]*t[i]);return r},vf=(e,t)=>{let r=e[0].dims,i=t??co(e[1]),a=_f(r,i),n=Z.size(a),s=e[0].dataType,o=$("input",s,r.length),u=k("output",s,a.length),l=c=>`
      const inputShape = ${o.indices(...r)};
      ${c.registerUniform("output_size","u32").declareVariables(o,u)}
      ${c.mainStart()}
      ${c.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.output_size")}
      let output_indices = ${u.offsetToIndices("global_idx")};
      var input_indices: ${o.type.indices};
      for (var i = 0; i < ${r.length}; i++) {
        let input_dim_i = ${o.indicesGet("uniforms.input_shape","i")};
        let input_dim_value = ${u.indicesGet("output_indices","i")}  % input_dim_i;

        ${o.indicesSet("input_indices","i","input_dim_value")}
      }
      ${u.setByOffset("global_idx",o.getByIndices("input_indices"))}
    }`;return{name:"Tile",shaderCache:{hint:`${i}`,inputDependencies:["rank"]},getRunData:()=>({outputs:[{dims:a,dataType:e[0].dataType}],dispatchGroup:{x:Math.ceil(n/64)},programUniforms:[{type:12,data:n},...$e(e[0].dims,a)]}),getShaderSource:l}},$f=e=>{bf(e.inputs),e.compute(vf(e.inputs),{inputs:[0]})}}),xf,Tf,Ef,zg=x(()=>{"use strict";Ce(),Me(),X(),xf=(e,t,r,i,a)=>{let n=k("output_data",a,r.length,4),s=$("a_data",t[1].dataType,t[1].dims.length,4),o=$("b_data",t[2].dataType,t[2].dims.length,4),u=$("c_data",t[0].dataType,t[0].dims.length,4),l,c=(m,g,b)=>`select(${g}, ${m}, ${b})`;if(!i)l=n.setByOffset("global_idx",c(s.getByOffset("global_idx"),o.getByOffset("global_idx"),u.getByOffset("global_idx")));else{let m=(g,b,w="")=>{let I=`a_data[index_a${b}][component_a${b}]`,R=`b_data[index_b${b}][component_b${b}]`,T=`bool(c_data[index_c${b}] & (0xffu << (component_c${b} * 8)))`;return`
            let output_indices${b} = ${n.offsetToIndices(`global_idx * 4u + ${b}u`)};
            let offset_a${b} = ${s.broadcastedIndicesToOffset(`output_indices${b}`,n)};
            let offset_b${b} = ${o.broadcastedIndicesToOffset(`output_indices${b}`,n)};
            let offset_c${b} = ${u.broadcastedIndicesToOffset(`output_indices${b}`,n)};
            let index_a${b} = offset_a${b} / 4u;
            let index_b${b} = offset_b${b} / 4u;
            let index_c${b} = offset_c${b} / 4u;
            let component_a${b} = offset_a${b} % 4u;
            let component_b${b} = offset_b${b} % 4u;
            let component_c${b} = offset_c${b} % 4u;
            ${g}[${b}] = ${w}(${c(I,R,T)});
          `};a===9?l=`
            var data = vec4<u32>(0);
            ${m("data",0,"u32")}
            ${m("data",1,"u32")}
            ${m("data",2,"u32")}
            ${m("data",3,"u32")}
            output_data[global_idx] = dot(vec4<u32>(0x1, 0x100, 0x10000, 0x1000000), vec4<u32>(data));`:l=`
            ${m("output_data[global_idx]",0)}
            ${m("output_data[global_idx]",1)}
            ${m("output_data[global_idx]",2)}
            ${m("output_data[global_idx]",3)}
          `}return`
        ${e.registerUniform("vec_size","u32").declareVariables(u,s,o,n)}
        ${e.mainStart()}
        ${e.guardAgainstOutOfBoundsWorkgroupSizes("uniforms.vec_size")}
        ${l}
      }`},Tf=e=>{let t=e[1].dims,r=e[2].dims,i=e[0].dims,a=e[1].dataType,n=!(Z.areEqual(t,r)&&Z.areEqual(r,i)),s=t,o=Z.size(t);if(n){let l=xr.calcShape(xr.calcShape(t,r,!1),i,!1);if(!l)throw new Error("Can't perform where op on the given tensors");s=l,o=Z.size(s)}let u=Math.ceil(o/4);return{name:"Where",shaderCache:{inputDependencies:["rank","rank","rank"]},getShaderSource:l=>xf(l,e,s,n,a),getRunData:()=>({outputs:[{dims:s,dataType:a}],dispatchGroup:{x:Math.ceil(o/64/4)},programUniforms:[{type:12,data:u},...$e(i,t,r,s)]})}},Ef=e=>{e.compute(Tf(e.inputs))}}),Sf,Rg=x(()=>{"use strict";jm(),$s(),Hm(),Km(),Zm(),Xm(),Qm(),rg(),ag(),ng(),sg(),og(),ug(),lg(),dg(),pg(),cg(),fg(),hg(),mg(),gg(),yg(),wg(),bg(),_g(),vg(),Pp(),$g(),xg(),Tg(),Eg(),Sg(),bs(),kg(),Hp(),Ig(),Ag(),Cg(),Gp(),Og(),st(),Ss(),zg(),Sf=new Map([["Abs",[Yu]],["Acos",[Ju]],["Acosh",[el]],["Add",[Vl]],["ArgMax",[Pu,vs]],["ArgMin",[Du,vs]],["Asin",[tl]],["Asinh",[rl]],["Atan",[il]],["Atanh",[al]],["Attention",[qu]],["AveragePool",[xc,$c]],["BatchNormalization",[Hu]],["BiasAdd",[Xu]],["BiasSplitGelu",[Ll]],["Cast",[sl,nl]],["Ceil",[ll]],["Clip",[ul]],["Concat",[ed,td]],["Conv",[Ls,Ps]],["ConvTranspose",[Id,Ed]],["Cos",[dl]],["Cosh",[pl]],["CumSum",[Cd,Od]],["DepthToSpace",[Md,Dd]],["DequantizeLinear",[zc,Rc]],["DFT",[qd,Gd]],["Div",[ql]],["Einsum",[Xd,Qd]],["Elu",[cl,vn]],["Equal",[Gl]],["Erf",[fl]],["Exp",[hl]],["Expand",[tp]],["FastGelu",[ip]],["Floor",[ml]],["FusedConv",[Ls,Ps]],["Gather",[op,sp]],["GatherElements",[wp,yp]],["GatherBlockQuantized",[fp,hp]],["GatherND",[lp,dp]],["Gelu",[gl]],["Gemm",[$p,vp]],["GlobalAveragePool",[Ec,Tc]],["GlobalMaxPool",[Ac,Ic]],["Greater",[Kl]],["GreaterOrEqual",[Xl]],["GridSample",[Op,zp]],["GroupQueryAttention",[Qp]],["HardSigmoid",[Tl,xl]],["HardSwish",[El]],["InstanceNormalization",[ec]],["LayerNormalization",[ic]],["LeakyRelu",[yl,vn]],["Less",[Zl]],["LessOrEqual",[Ql]],["Log",[Rl]],["MatMul",[nc]],["MatMulNBits",[lc,dc]],["MaxPool",[Sc,kc]],["Mul",[Wl]],["MultiHeadAttention",[Dp,Bp]],["Neg",[bl]],["Not",[wl]],["Pad",[bc]],["Pow",[jl]],["QuickGelu",[Dl,vn]],["Range",[Dc]],["Reciprocal",[_l]],["ReduceMin",[Ou]],["ReduceMean",[Su]],["ReduceMax",[Cu]],["ReduceSum",[Ru]],["ReduceProd",[zu]],["ReduceL1",[ku]],["ReduceL2",[Iu]],["ReduceLogSum",[Mu]],["ReduceLogSumExp",[Au]],["ReduceSumSquare",[Bu]],["Relu",[vl]],["Resize",[af,nf]],["RotaryEmbedding",[jp]],["ScatterND",[Nc,Lc]],["Sigmoid",[$l]],["Sin",[Sl]],["Sinh",[kl]],["Slice",[ff,hf]],["SkipLayerNormalization",[uf]],["Split",[Vp,qp]],["Sqrt",[Il]],["Softmax",[yf,wf]],["Sub",[Hl]],["Tan",[Al]],["Tanh",[Cl]],["ThresholdedRelu",[zl,vn]],["Tile",[$f]],["Transpose",[Pe,Be]],["Where",[Ef]]])}),kf,Bg=x(()=>{"use strict";kt(),er(),X(),kf=class{constructor(e){this.backend=e,this.repo=new Map,this.attributesBound=!1}getArtifact(e){return this.repo.get(e)}setArtifact(e,t){this.repo.set(e,t)}run(e,t,r,i,a){ut(e.programInfo.name);let n=this.backend.device,s=this.backend.getComputePassEncoder();this.backend.writeTimestamp(this.backend.pendingDispatchNumber*2);let o=[];for(let l of t)o.push({binding:o.length,resource:{buffer:l.buffer}});for(let l of r)o.push({binding:o.length,resource:{buffer:l.buffer}});a&&o.push({binding:o.length,resource:a});let u=n.createBindGroup({layout:e.computePipeline.getBindGroupLayout(0),entries:o,label:e.programInfo.name});if(this.backend.sessionStatus==="capturing"){let l={kernelId:this.backend.currentKernelId,computePipeline:e.computePipeline,bindGroup:u,dispatchGroup:i};this.backend.capturedCommandList.get(this.backend.currentSessionId).push(l)}s.setPipeline(e.computePipeline),s.setBindGroup(0,u),s.dispatchWorkgroups(...i),this.backend.writeTimestamp(this.backend.pendingDispatchNumber*2+1),this.backend.pendingDispatchNumber++,(this.backend.pendingDispatchNumber>=this.backend.maxDispatchNumber||this.backend.queryType==="at-passes")&&this.backend.endComputePass(),this.backend.pendingDispatchNumber>=this.backend.maxDispatchNumber&&this.backend.flush(),tt(e.programInfo.name)}dispose(){}build(e,t){ut(e.name);let r=this.backend.device,i=[];[{feature:"shader-f16",extension:"f16"},{feature:"subgroups",extension:"subgroups"}].forEach(l=>{r.features.has(l.feature)&&i.push(`enable ${l.extension};`)});let a=K(t,this.backend.device.limits),n=e.getShaderSource(a),s=`${i.join(`
`)}
${a.additionalImplementations}
${n}`,o=r.createShaderModule({code:s,label:e.name});Ke("verbose",()=>`[WebGPU] ${e.name} shader code: ${s}`);let u=r.createComputePipeline({compute:{module:o,entryPoint:"main"},layout:"auto",label:e.name});return tt(e.name),{programInfo:e,computePipeline:u,uniformVariablesInfo:a.variablesInfo}}normalizeDispatchGroupSize(e){let t=typeof e=="number"?e:e.x,r=typeof e=="number"?1:e.y||1,i=typeof e=="number"?1:e.z||1,a=this.backend.device.limits.maxComputeWorkgroupsPerDimension;if(t<=a&&r<=a&&i<=a)return[t,r,i];let n=t*r*i,s=Math.ceil(Math.sqrt(n));if(s>a){if(s=Math.ceil(Math.cbrt(n)),s>a)throw new Error("Total dispatch size exceeds WebGPU maximum.");return[s,s,s]}else return[s,s,1]}}}),If={};q(If,{WebGpuBackend:()=>zf});var Af,Cf,Of,zf,Mg=x(()=>{"use strict";kt(),Ce(),er(),Di(),Da(),Rg(),Bg(),Af=(e,t)=>{if(t.length!==e.length)throw new Error(`inputDependencies length ${t.length} is not equal to inputTensors length ${e.length}.`);let r=[];for(let i=0;i<e.length;++i){let a=e[i].dataType;switch(t[i]){case"none":{r.push("");break}case"type":{r.push(`${a}`);break}case"rank":{let n=e[i].dims.length;r.push(`${a};${n}`);break}case"dims":{let n=e[i].dims.join(",");r.push(`${a};${n}`);break}default:throw new Error(`unsupported input dependency: ${t[i]}`)}}return r.join("|")},Cf=(e,t,r)=>{var a,n;let i=e.name;return(a=e.shaderCache)!=null&&a.hint&&(i+="["+e.shaderCache.hint+"]"),i+=":"+r+`:${Af(t,((n=e.shaderCache)==null?void 0:n.inputDependencies)??new Array(t.length).fill("dims"))}`,i},Of=class{constructor(e){e&&(this.architecture=e.architecture,this.vendor=e.vendor)}isArchitecture(e){return this.architecture===e}isVendor(e){return this.vendor===e}},zf=class{constructor(){this.currentSessionId=null,this.currentKernelId=null,this.commandEncoder=null,this.computePassEncoder=null,this.maxDispatchNumber=16,this.pendingDispatchNumber=0,this.pendingKernels=[],this.pendingQueries=new Map,this.sessionStatus="default",this.capturedCommandList=new Map,this.capturedPendingKernels=new Map,this.sessionExternalDataMapping=new Map}get currentKernelCustomData(){if(this.currentKernelId===null)throw new Error("currentKernelCustomData(): currentKernelId is null. (should not happen)");let e=this.kernelCustomData.get(this.currentKernelId);return e||(e={},this.kernelCustomData.set(this.currentKernelId,e)),e}async initialize(e,t){this.env=e;let r=[],i={requiredLimits:{maxComputeWorkgroupStorageSize:t.limits.maxComputeWorkgroupStorageSize,maxComputeWorkgroupsPerDimension:t.limits.maxComputeWorkgroupsPerDimension,maxStorageBufferBindingSize:t.limits.maxStorageBufferBindingSize,maxBufferSize:t.limits.maxBufferSize,maxComputeInvocationsPerWorkgroup:t.limits.maxComputeInvocationsPerWorkgroup,maxComputeWorkgroupSizeX:t.limits.maxComputeWorkgroupSizeX,maxComputeWorkgroupSizeY:t.limits.maxComputeWorkgroupSizeY,maxComputeWorkgroupSizeZ:t.limits.maxComputeWorkgroupSizeZ},requiredFeatures:r},a=o=>t.features.has(o)&&r.push(o)&&!0;a("chromium-experimental-timestamp-query-inside-passes")||a("timestamp-query"),a("shader-f16"),a("subgroups"),this.device=await t.requestDevice(i);let n=t,s=t.info??(typeof n.requestAdapterInfo=="function"?await n.requestAdapterInfo():void 0);this.adapterInfo=new Of(s),this.gpuDataManager=ha(this),this.programManager=new kf(this),this.kernels=new Map,this.kernelPersistentData=new Map,this.kernelCustomData=new Map,ca(e.logLevel,!!e.debug),this.device.onuncapturederror=o=>{o.error instanceof GPUValidationError&&console.error(`An uncaught WebGPU validation error was raised: ${o.error.message}`)},Object.defineProperty(this.env.webgpu,"device",{value:this.device,writable:!1,enumerable:!0,configurable:!0}),Object.defineProperty(this.env.webgpu,"adapter",{value:t,writable:!1,enumerable:!0,configurable:!1}),this.setQueryType()}dispose(){var e;typeof this.querySet<"u"&&this.querySet.destroy(),this.gpuDataManager.dispose(),this.device&&((e=this.env)!=null&&e.webgpu)&&this.device.lost.then(()=>{delete this.env.webgpu.device})}getCommandEncoder(){return this.commandEncoder||(this.commandEncoder=this.device.createCommandEncoder()),this.commandEncoder}getComputePassEncoder(){if(!this.computePassEncoder){let e=this.getCommandEncoder(),t={};this.queryType==="at-passes"&&(t.timestampWrites={querySet:this.querySet,beginningOfPassWriteIndex:this.pendingDispatchNumber*2,endOfPassWriteIndex:this.pendingDispatchNumber*2+1}),this.computePassEncoder=e.beginComputePass(t)}return this.computePassEncoder}endComputePass(){this.computePassEncoder&&(this.computePassEncoder.end(),this.computePassEncoder=null)}flush(){if(!this.commandEncoder)return;ut(),this.endComputePass();let e;this.queryType!=="none"&&(this.commandEncoder.resolveQuerySet(this.querySet,0,this.pendingDispatchNumber*2,this.queryResolveBuffer,0),e=this.device.createBuffer({size:this.pendingDispatchNumber*2*8,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST}),this.pendingQueries.set(e,this.pendingKernels),this.pendingKernels=[],this.commandEncoder.copyBufferToBuffer(this.queryResolveBuffer,0,e,0,this.pendingDispatchNumber*2*8)),this.device.queue.submit([this.commandEncoder.finish()]),this.gpuDataManager.refreshPendingBuffers(),this.commandEncoder=null,this.pendingDispatchNumber=0,this.queryType!=="none"&&e.mapAsync(GPUMapMode.READ).then(()=>{var i;let t=new BigUint64Array(e.getMappedRange()),r=this.pendingQueries.get(e);for(let a=0;a<t.length/2;a++){let n=r[a],s=n.kernelId,o=this.kernels.get(s),u=o.kernelType,l=o.kernelName,c=n.programName,m=n.inputTensorViews,g=n.outputTensorViews,b=t[a*2],w=t[a*2+1];typeof this.queryTimeBase>"u"&&(this.queryTimeBase=b);let I=Number(b-this.queryTimeBase),R=Number(w-this.queryTimeBase);if(!Number.isSafeInteger(I)||!Number.isSafeInteger(R))throw new RangeError("incorrect timestamp range");if((i=this.env.webgpu.profiling)!=null&&i.ondata)this.env.webgpu.profiling.ondata({version:1,inputsMetadata:m.map(T=>({dims:T.dims,dataType:ur(T.dataType)})),outputsMetadata:g.map(T=>({dims:T.dims,dataType:ur(T.dataType)})),kernelId:s,kernelType:u,kernelName:l,programName:c,startTime:I,endTime:R});else{let T="";m.forEach((M,D)=>{T+=`input[${D}]: [${M.dims}] | ${ur(M.dataType)}, `});let v="";g.forEach((M,D)=>{v+=`output[${D}]: [${M.dims}] | ${ur(M.dataType)}, `}),console.log(`[profiling] kernel "${s}|${u}|${l}|${c}" ${T}${v}start time: ${I} ns, execution time: ${R-I} ns`)}Ye("GPU",`${c}::${b}::${w}`)}e.unmap(),this.pendingQueries.delete(e)}),tt()}run(e,t,r,i,a,n){ut(e.name);let s=[];for(let v=0;v<t.length;++v){let M=t[v].data;if(M===0)continue;let D=this.gpuDataManager.get(M);if(!D)throw new Error(`no GPU data for input: ${M}`);s.push(D)}let{outputs:o,dispatchGroup:u,programUniforms:l}=e.getRunData(t),c=r.length===0?o.map((v,M)=>M):r;if(c.length!==o.length)throw new Error(`Output size ${c.length} must be equal to ${o.length}.`);let m=[],g=[];for(let v=0;v<o.length;++v){if(!Number.isInteger(c[v])||c[v]<-3||c[v]>=n)throw new Error(`Invalid output index: ${c[v]}`);if(c[v]===-3)continue;let M=c[v]===-1,D=c[v]===-2,P=M||D?a(o[v].dataType,o[v].dims):i(c[v],o[v].dataType,o[v].dims);if(m.push(P),P.data===0)continue;let V=this.gpuDataManager.get(P.data);if(!V)throw new Error(`no GPU data for output: ${P.data}`);if(M&&this.temporaryData.push(V),D){let H=this.kernelPersistentData.get(this.currentKernelId);H||(H=[],this.kernelPersistentData.set(this.currentKernelId,H)),H.push(V)}g.push(V)}if(s.length!==t.length||g.length!==m.length){if(g.length===0)return tt(e.name),m;throw new Error(`Program ${e.name} has zero-sized tensor(s) in inputs or outputs. This is not supported now.`)}let b;if(l){let v=0,M=[];l.forEach(H=>{let J=typeof H.data=="number"?[H.data]:H.data;if(J.length===0)return;let se=H.type===10?2:4,me,Oe;H.type===10?(Oe=J.length>4?16:J.length>2?8:J.length*se,me=J.length>4?16:se*J.length):(Oe=J.length<=2?J.length*se:16,me=16),v=Math.ceil(v/Oe)*Oe,M.push(v);let ve=H.type===10?8:4;v+=J.length>4?Math.ceil(J.length/ve)*me:J.length*se});let D=16;v=Math.ceil(v/D)*D;let P=new ArrayBuffer(v);l.forEach((H,J)=>{let se=M[J],me=typeof H.data=="number"?[H.data]:H.data;if(H.type===6)new Int32Array(P,se,me.length).set(me);else if(H.type===12)new Uint32Array(P,se,me.length).set(me);else if(H.type===10)new Uint16Array(P,se,me.length).set(me);else if(H.type===1)new Float32Array(P,se,me.length).set(me);else throw new Error(`Unsupported uniform type: ${ur(H.type)}`)});let V=this.gpuDataManager.create(v,GPUBufferUsage.COPY_DST|GPUBufferUsage.UNIFORM);this.device.queue.writeBuffer(V.buffer,0,P,0,v),this.gpuDataManager.release(V.id),b={offset:0,size:v,buffer:V.buffer}}let w=this.programManager.normalizeDispatchGroupSize(u),I=w[1]===1&&w[2]===1,R=Cf(e,t,I),T=this.programManager.getArtifact(R);if(T||(T=this.programManager.build(e,w),this.programManager.setArtifact(R,T),Ke("info",()=>`[artifact] key: ${R}, programName: ${e.name}`)),l&&T.uniformVariablesInfo){if(l.length!==T.uniformVariablesInfo.length)throw new Error(`Uniform variables count mismatch: expect ${T.uniformVariablesInfo.length}, got ${l.length} in program "${T.programInfo.name}".`);for(let v=0;v<l.length;v++){let M=l[v],D=M.type,P=typeof M.data=="number"?1:M.data.length,[V,H]=T.uniformVariablesInfo[v];if(D!==V||P!==H)throw new Error(`Uniform variable ${v} mismatch: expect type ${V} with size ${H}, got type ${D} with size ${P} in program "${T.programInfo.name}".`)}}if(Ke("info",()=>`[ProgramManager] run "${e.name}" (key=${R}) with ${w[0]}x${w[1]}x${w[2]}`),this.queryType!=="none"||this.sessionStatus==="capturing"){let v={kernelId:this.currentKernelId,programName:T.programInfo.name,inputTensorViews:t,outputTensorViews:m};this.pendingKernels.push(v),this.sessionStatus==="capturing"&&this.capturedPendingKernels.get(this.currentSessionId).push(v)}return this.programManager.run(T,s,g,w,b),tt(e.name),m}upload(e,t){this.gpuDataManager.upload(e,t)}memcpy(e,t){this.gpuDataManager.memcpy(e,t)}async download(e,t){await this.gpuDataManager.download(e,t)}alloc(e){return this.gpuDataManager.create(e).id}free(e){return this.gpuDataManager.release(e)}createKernel(e,t,r,i){let a=Sf.get(e);if(!a)throw new Error(`kernel not implemented: ${e}`);let n={kernelType:e,kernelName:i,kernelEntry:a[0],attributes:[a[1],r]};this.kernels.set(t,n)}releaseKernel(e){let t=this.kernelPersistentData.get(e);if(t){for(let r of t)this.gpuDataManager.release(r.id);this.kernelPersistentData.delete(e)}this.kernelCustomData.delete(e),this.kernels.delete(e)}computeKernel(e,t,r){let i=this.kernels.get(e);if(!i)throw new Error(`kernel not created: ${e}`);let a=i.kernelType,n=i.kernelName,s=i.kernelEntry,o=i.attributes;if(this.currentKernelId!==null)throw new Error(`kernel "[${a}] ${n}" is not allowed to be called recursively`);this.currentKernelId=e,o[0]&&(o[1]=o[0](o[1]),o[0]=void 0),Ke("info",()=>`[WebGPU] Start to run kernel "[${a}] ${n}"...`);let u=this.env.debug;this.temporaryData=[];try{return u&&this.device.pushErrorScope("validation"),s(t,o[1]),0}catch(l){return r.push(Promise.resolve(`[WebGPU] Kernel "[${a}] ${n}" failed. ${l}`)),1}finally{u&&r.push(this.device.popErrorScope().then(l=>l?`GPU validation error for kernel "[${a}] ${n}": ${l.message}`:null));for(let l of this.temporaryData)this.gpuDataManager.release(l.id);this.temporaryData=[],this.currentKernelId=null}}registerBuffer(e,t,r,i){let a=this.sessionExternalDataMapping.get(e);a||(a=new Map,this.sessionExternalDataMapping.set(e,a));let n=a.get(t),s=this.gpuDataManager.registerExternalBuffer(r,i,n);return a.set(t,[s,r]),s}unregisterBuffers(e){let t=this.sessionExternalDataMapping.get(e);t&&(t.forEach(r=>this.gpuDataManager.unregisterExternalBuffer(r[0])),this.sessionExternalDataMapping.delete(e))}getBuffer(e){let t=this.gpuDataManager.get(e);if(!t)throw new Error(`no GPU data for buffer: ${e}`);return t.buffer}createDownloader(e,t,r){return async()=>{let i=await Ni(this,e,t);return hi(i.buffer,r)}}writeTimestamp(e){this.queryType==="inside-passes"&&this.computePassEncoder.writeTimestamp(this.querySet,e)}setQueryType(){var e;this.queryType="none",(((e=this.env.webgpu.profiling)==null?void 0:e.mode)==="default"||(typeof this.env.trace>"u"?this.env.wasm.trace:this.env.trace))&&(this.device.features.has("chromium-experimental-timestamp-query-inside-passes")?this.queryType="inside-passes":this.device.features.has("timestamp-query")&&(this.queryType="at-passes"),this.queryType!=="none"&&typeof this.querySet>"u"&&(this.querySet=this.device.createQuerySet({type:"timestamp",count:this.maxDispatchNumber*2}),this.queryResolveBuffer=this.device.createBuffer({size:this.maxDispatchNumber*2*8,usage:GPUBufferUsage.COPY_SRC|GPUBufferUsage.QUERY_RESOLVE})))}captureBegin(){Ke("info","captureBegin"),this.capturedCommandList.get(this.currentSessionId)||this.capturedCommandList.set(this.currentSessionId,[]),this.capturedPendingKernels.get(this.currentSessionId)||this.capturedPendingKernels.set(this.currentSessionId,[]),this.flush(),this.sessionStatus="capturing"}captureEnd(){Ke("info","captureEnd"),this.flush(),this.sessionStatus="default"}replay(){Ke("info","replay"),this.sessionStatus="replaying";let e=this.capturedCommandList.get(this.currentSessionId),t=this.capturedPendingKernels.get(this.currentSessionId),r=e.length;this.pendingKernels=[];for(let i=0;i<r;i++){let a=this.getComputePassEncoder(),n=e[i];this.writeTimestamp(this.pendingDispatchNumber*2),a.setPipeline(n.computePipeline),a.setBindGroup(0,n.bindGroup),a.dispatchWorkgroups(...n.dispatchGroup),this.writeTimestamp(this.pendingDispatchNumber*2+1),this.pendingDispatchNumber++,this.queryType!=="none"&&this.pendingKernels.push(t[i]),(this.pendingDispatchNumber>=this.maxDispatchNumber||this.queryType==="at-passes")&&this.endComputePass(),this.pendingDispatchNumber>=this.maxDispatchNumber&&this.flush()}this.flush(),this.sessionStatus="default"}onCreateSession(){this.gpuDataManager.onCreateSession()}onReleaseSession(e){this.unregisterBuffers(e),this.capturedCommandList.has(e)&&this.capturedCommandList.delete(e),this.capturedPendingKernels.has(e)&&this.capturedPendingKernels.delete(e),this.gpuDataManager.onReleaseSession(e)}onRunStart(e){this.currentSessionId=e,this.setQueryType()}}}),Rf={};q(Rf,{init:()=>Mf});var rs,Bf,Mf,Dg=x(()=>{"use strict";Ce(),er(),Me(),Ma(),rs=class Gh{constructor(t,r,i,a){this.module=t,this.dataType=r,this.data=i,this.dims=a}getFloat32Array(){if(this.dataType!==1)throw new Error("Invalid data type");let t=Z.size(this.dims);return t===0?new Float32Array:new Float32Array(this.module.HEAP8.buffer,this.data,t)}getBigInt64Array(){if(this.dataType!==7)throw new Error("Invalid data type");let t=Z.size(this.dims);return t===0?new BigInt64Array:new BigInt64Array(this.module.HEAP8.buffer,this.data,t)}getInt32Array(){if(this.dataType!==6)throw new Error("Invalid data type");let t=Z.size(this.dims);return t===0?new Int32Array:new Int32Array(this.module.HEAP8.buffer,this.data,t)}getUint16Array(){if(this.dataType!==10&&this.dataType!==4)throw new Error("Invalid data type");let t=Z.size(this.dims);return t===0?new Uint16Array:new Uint16Array(this.module.HEAP8.buffer,this.data,t)}reshape(t){if(Z.size(t)!==Z.size(this.dims))throw new Error("Invalid new shape");return new Gh(this.module,this.dataType,this.data,t)}},Bf=class{constructor(e,t,r){this.module=e,this.backend=t,this.customDataOffset=0,this.customDataSize=0,this.adapterInfo=t.adapterInfo,this.deviceLimits=t.device.limits;let i=e.PTR_SIZE,a=r/e.PTR_SIZE,n=i===4?"i32":"i64";this.opKernelContext=Number(e.getValue(i*a++,n));let s=Number(e.getValue(i*a++,n));this.outputCount=Number(e.getValue(i*a++,n)),this.customDataOffset=Number(e.getValue(i*a++,"*")),this.customDataSize=Number(e.getValue(i*a++,n));let o=[];for(let u=0;u<s;u++){let l=Number(e.getValue(i*a++,n)),c=Number(e.getValue(i*a++,"*")),m=Number(e.getValue(i*a++,n)),g=[];for(let b=0;b<m;b++)g.push(Number(e.getValue(i*a++,n)));o.push(new rs(e,l,c,g))}this.inputs=o}get kernelCustomData(){return this.backend.currentKernelCustomData}get customDataBuffer(){return this.module.HEAPU8.subarray(this.customDataOffset,this.customDataOffset+this.customDataSize)}compute(e,t){var s;let r=((s=t==null?void 0:t.inputs)==null?void 0:s.map(o=>typeof o=="number"?this.inputs[o]:o))??this.inputs,i=(t==null?void 0:t.outputs)??[],a=(o,u,l)=>new rs(this.module,u,this.output(o,l),l),n=(o,u)=>{let l=jt(o,u);if(!l)throw new Error(`Unsupported data type: ${o}`);let c=l>0?this.backend.gpuDataManager.create(l).id:0;return new rs(this.module,o,c,u)};return this.backend.run(e,r,i,a,n,this.outputCount)}output(e,t){let r=this.module.stackSave();try{let i=this.module.PTR_SIZE,a=i===4?"i32":"i64",n=this.module.stackAlloc((1+t.length)*i);this.module.setValue(n,t.length,a);for(let s=0;s<t.length;s++)this.module.setValue(n+i*(s+1),t[s],a);return this.module._JsepOutput(this.opKernelContext,e,n)}catch(i){throw new Error(`Failed to generate kernel's output[${e}] with dims [${t}]. If you are running with pre-allocated output, please make sure the output type/dims are correct. Error: ${i}`)}finally{this.module.stackRestore(r)}}},Mf=async(e,t,r,i)=>{let a=t.jsepInit;if(!a)throw new Error("Failed to initialize JSEP. The WebAssembly module is not built with JSEP support.");if(e==="webgpu"){let n=(Mg(),ee(If)).WebGpuBackend,s=new n;await s.initialize(r,i),a("webgpu",[s,o=>s.alloc(Number(o)),o=>s.free(o),(o,u,l,c=!1)=>{if(c)Ke("verbose",()=>`[WebGPU] jsepCopyGpuToGpu: src=${Number(o)}, dst=${Number(u)}, size=${Number(l)}`),s.memcpy(Number(o),Number(u));else{Ke("verbose",()=>`[WebGPU] jsepCopyCpuToGpu: dataOffset=${Number(o)}, gpuDataId=${Number(u)}, size=${Number(l)}`);let m=t.HEAPU8.subarray(Number(o>>>0),Number(o>>>0)+Number(l));s.upload(Number(u),m)}},async(o,u,l)=>{Ke("verbose",()=>`[WebGPU] jsepCopyGpuToCpu: gpuDataId=${o}, dataOffset=${u}, size=${l}`),await s.download(Number(o),()=>t.HEAPU8.subarray(Number(u)>>>0,Number(u+l)>>>0))},(o,u,l)=>s.createKernel(o,Number(u),l,t.UTF8ToString(t._JsepGetNodeName(Number(u)))),o=>s.releaseKernel(o),(o,u,l,c)=>{Ke("verbose",()=>`[WebGPU] jsepRun: sessionHandle=${l}, kernel=${o}, contextDataOffset=${u}`);let m=new Bf(t,s,Number(u));return s.computeKernel(Number(o),m,c)},()=>s.captureBegin(),()=>s.captureEnd(),()=>s.replay()])}else{let n=new Ui(r);a("webnn",[n,()=>n.reserveTensorId(),s=>n.releaseTensorId(s),async(s,o,u,l,c)=>n.ensureTensor(s,o,u,l,c),(s,o)=>{n.uploadTensor(s,o)},async(s,o)=>n.downloadTensor(s,o),(s,o)=>n.registerMLContext(s,o),!!r.trace])}}}),Df,fo,ho,ba,Pf,mo,is,go,yo,An,Uf,Ka,Lf,Nf,wo,bo,_o,vo,Ff=x(()=>{"use strict";kt(),wn(),bn(),Ce(),Yt(),Ci(),Ri(),Df=(e,t)=>{Ae()._OrtInit(e,t)!==0&&_e("Can't initialize onnxruntime.")},fo=async e=>{Df(e.wasm.numThreads,ci(e.logLevel))},ho=async(e,t)=>{var i,a;(a=(i=Ae()).asyncInit)==null||a.call(i);let r=e.webgpu.adapter;if(t==="webgpu"){if(typeof navigator>"u"||!navigator.gpu)throw new Error("WebGPU is not supported in current environment");if(r){if(typeof r.limits!="object"||typeof r.features!="object"||typeof r.requestDevice!="function")throw new Error("Invalid GPU adapter set in `env.webgpu.adapter`. It must be a GPUAdapter object.")}else{let n=e.webgpu.powerPreference;if(n!==void 0&&n!=="low-power"&&n!=="high-performance")throw new Error(`Invalid powerPreference setting: "${n}"`);let s=e.webgpu.forceFallbackAdapter;if(s!==void 0&&typeof s!="boolean")throw new Error(`Invalid forceFallbackAdapter setting: "${s}"`);if(r=await navigator.gpu.requestAdapter({powerPreference:n,forceFallbackAdapter:s}),!r)throw new Error('Failed to get GPU adapter. You may need to enable flag "--enable-unsafe-webgpu" if you are using Chrome.')}}if(t==="webnn"&&(typeof navigator>"u"||!navigator.ml))throw new Error("WebNN is not supported in current environment");{let n=(Dg(),ee(Rf)).init;t==="webgpu"&&await n("webgpu",Ae(),e,r),t==="webnn"&&await n("webnn",Ae(),e)}},ba=new Map,Pf=e=>{let t=Ae(),r=t.stackSave();try{let i=t.PTR_SIZE,a=t.stackAlloc(2*i);t._OrtGetInputOutputCount(e,a,a+i)!==0&&_e("Can't get session input/output count.");let n=i===4?"i32":"i64";return[Number(t.getValue(a,n)),Number(t.getValue(a+i,n))]}finally{t.stackRestore(r)}},mo=(e,t)=>{let r=Ae(),i=r.stackSave(),a=0;try{let n=r.PTR_SIZE,s=r.stackAlloc(2*n);r._OrtGetInputOutputMetadata(e,t,s,s+n)!==0&&_e("Can't get session input/output metadata.");let o=Number(r.getValue(s,"*"));a=Number(r.getValue(s+n,"*"));let u=r.HEAP32[a/4];if(u===0)return[o,0];let l=r.HEAPU32[a/4+1],c=[];for(let m=0;m<l;m++){let g=Number(r.getValue(a+8+m*n,"*"));c.push(g!==0?r.UTF8ToString(g):Number(r.getValue(a+8+(m+l)*n,"*")))}return[o,u,c]}finally{r.stackRestore(i),a!==0&&r._OrtFree(a)}},is=e=>{let t=Ae(),r=t._malloc(e.byteLength);if(r===0)throw new Error(`Can't create a session. failed to allocate a buffer of size ${e.byteLength}.`);return t.HEAPU8.set(e,r),[r,e.byteLength]},go=async(e,t)=>{var m,g,b,w;let r,i,a=Ae();Array.isArray(e)?[r,i]=e:e.buffer===a.HEAPU8.buffer?[r,i]=[e.byteOffset,e.byteLength]:[r,i]=is(e);let n=0,s=0,o=0,u=[],l=[],c=[];try{if([s,u]=await Oa(t),(t==null?void 0:t.externalData)&&a.mountExternalData){let J=[];for(let se of t.externalData){let me=typeof se=="string"?se:se.path,Oe=typeof se=="string"?se:se.data;J.push(Or(Oe).then(ve=>{a.mountExternalData(me,ve)}))}await Promise.all(J)}for(let J of(t==null?void 0:t.executionProviders)??[])if((typeof J=="string"?J:J.name)==="webnn"){if(a.shouldTransferToMLTensor=!1,typeof J!="string"){let se=J,me=se==null?void 0:se.context,Oe=se==null?void 0:se.gpuDevice,ve=se==null?void 0:se.deviceType,Ee=se==null?void 0:se.powerPreference;me?a.currentContext=me:Oe?a.currentContext=await a.webnnCreateMLContext(Oe):a.currentContext=await a.webnnCreateMLContext({deviceType:ve,powerPreference:Ee})}else a.currentContext=await a.webnnCreateMLContext();break}n=await a._OrtCreateSession(r,i,s),(m=a.webgpuOnCreateSession)==null||m.call(a,n),n===0&&_e("Can't create a session."),(g=a.jsepOnCreateSession)==null||g.call(a),a.currentContext&&(a.webnnRegisterMLContext(n,a.currentContext),a.currentContext=void 0,a.shouldTransferToMLTensor=!0);let[I,R]=Pf(n),T=!!(t!=null&&t.enableGraphCapture),v=[],M=[],D=[],P=[],V=[];for(let J=0;J<I;J++){let[se,me,Oe]=mo(n,J);se===0&&_e("Can't get an input name."),l.push(se);let ve=a.UTF8ToString(se);v.push(ve),D.push(me===0?{name:ve,isTensor:!1}:{name:ve,isTensor:!0,type:ur(me),shape:Oe})}for(let J=0;J<R;J++){let[se,me,Oe]=mo(n,J+I);se===0&&_e("Can't get an output name."),c.push(se);let ve=a.UTF8ToString(se);M.push(ve),P.push(me===0?{name:ve,isTensor:!1}:{name:ve,isTensor:!0,type:ur(me),shape:Oe});{if(T&&(t==null?void 0:t.preferredOutputLocation)===void 0){V.push("gpu-buffer");continue}let Ee=typeof(t==null?void 0:t.preferredOutputLocation)=="string"?t.preferredOutputLocation:((b=t==null?void 0:t.preferredOutputLocation)==null?void 0:b[ve])??"cpu",it=a.webnnIsGraphOutput;if(Ee==="cpu"&&it&&it(n,ve)){V.push("ml-tensor-cpu-output");continue}if(Ee!=="cpu"&&Ee!=="cpu-pinned"&&Ee!=="gpu-buffer"&&Ee!=="ml-tensor")throw new Error(`Not supported preferred output location: ${Ee}.`);if(T&&Ee!=="gpu-buffer")throw new Error(`Not supported preferred output location: ${Ee}. Only 'gpu-buffer' location is supported when enableGraphCapture is true.`);V.push(Ee)}}let H=null;return V.some(J=>J==="gpu-buffer"||J==="ml-tensor"||J==="ml-tensor-cpu-output")&&(o=a._OrtCreateBinding(n),o===0&&_e("Can't create IO binding."),H={handle:o,outputPreferredLocations:V,outputPreferredLocationsEncoded:V.map(J=>J==="ml-tensor-cpu-output"?"ml-tensor":J).map(J=>la(J))}),ba.set(n,[n,l,c,H,T,!1]),[n,v,M,D,P]}catch(I){throw l.forEach(R=>a._OrtFree(R)),c.forEach(R=>a._OrtFree(R)),o!==0&&a._OrtReleaseBinding(o)!==0&&_e("Can't release IO binding."),n!==0&&a._OrtReleaseSession(n)!==0&&_e("Can't release session."),I}finally{a._free(r),s!==0&&a._OrtReleaseSessionOptions(s)!==0&&_e("Can't release session options."),u.forEach(I=>a._free(I)),(w=a.unmountExternalData)==null||w.call(a)}},yo=e=>{var u,l,c;let t=Ae(),r=ba.get(e);if(!r)throw new Error(`cannot release session. invalid session id: ${e}`);let[i,a,n,s,o]=r;s&&(o&&t._OrtClearBoundOutputs(s.handle)!==0&&_e("Can't clear bound outputs."),t._OrtReleaseBinding(s.handle)!==0&&_e("Can't release IO binding.")),(u=t.jsepOnReleaseSession)==null||u.call(t,e),(l=t.webnnOnReleaseSession)==null||l.call(t,e),(c=t.webgpuOnReleaseSession)==null||c.call(t,e),a.forEach(m=>t._OrtFree(m)),n.forEach(m=>t._OrtFree(m)),t._OrtReleaseSession(i)!==0&&_e("Can't release session."),ba.delete(e)},An=new Map,Uf=1,Ka=new Map,Lf=e=>{let t=Ae(),r=t._malloc(e.byteLength);if(r===0)throw new Error(`Can't create a LoRA adapter. failed to allocate a buffer of size ${e.byteLength}.`);try{t.HEAPU8.set(e,r);let i=t._OrtCreateLoraAdapter(r,e.byteLength);i===0&&_e("Can't create a LoRA adapter.");let a=Uf++;return An.set(a,i),a}finally{t._free(r)}},Nf=e=>{let t=Ae(),r=An.get(e);if(r===void 0)throw new Error(`cannot release LoRA adapter. invalid adapter id: ${e}`);if(Ka.has(e))throw new Error(`cannot release LoRA adapter. the adapter is used by a run in progress. adapter id: ${e}`);t._OrtReleaseLoraAdapter(r)!==0&&_e("Can't release LoRA adapter."),An.delete(e)},wo=async(e,t,r,i,a,n,s=!1)=>{if(!e){t.push(0);return}let o=Ae(),u=o.PTR_SIZE,l=e[0],c=e[1],m=e[3],g=m,b,w;if(l==="string"&&(m==="gpu-buffer"||m==="ml-tensor"))throw new Error("String tensor is not supported on GPU.");if(s&&m!=="gpu-buffer")throw new Error(`External buffer must be provided for input/output index ${n} when enableGraphCapture is true.`);if(m==="gpu-buffer"){let T=e[2].gpuBuffer;w=jt(or(l),c);{let v=o.jsepRegisterBuffer;if(!v)throw new Error('Tensor location "gpu-buffer" is not supported without using WebGPU.');b=v(i,n,T,w)}}else if(m==="ml-tensor"){let T=e[2].mlTensor;w=jt(or(l),c);let v=o.webnnRegisterMLTensor;if(!v)throw new Error('Tensor location "ml-tensor" is not supported without using WebNN.');b=v(i,T,or(l),c)}else{let T=e[2];if(Array.isArray(T)){w=u*T.length,b=o._malloc(w),r.push(b);for(let v=0;v<T.length;v++){if(typeof T[v]!="string")throw new TypeError(`tensor data at index ${v} is not a string`);o.setValue(b+v*u,$t(T[v],r),"*")}}else{let v=o.webnnIsGraphInput,M=o.webnnIsGraphOutput;if(l!=="string"&&v&&M){let D=o.UTF8ToString(a);if(v(i,D)||M(i,D)){let P=or(l);w=jt(P,c),g="ml-tensor";let V=o.webnnCreateTemporaryTensor,H=o.webnnUploadTensor;if(!V||!H)throw new Error('Tensor location "ml-tensor" is not supported without using WebNN.');let J=await V(i,P,c);H(J,new Uint8Array(T.buffer,T.byteOffset,T.byteLength)),b=J}else w=T.byteLength,b=o._malloc(w),r.push(b),o.HEAPU8.set(new Uint8Array(T.buffer,T.byteOffset,w),b)}else w=T.byteLength,b=o._malloc(w),r.push(b),o.HEAPU8.set(new Uint8Array(T.buffer,T.byteOffset,w),b)}}let I=o.stackSave(),R=o.stackAlloc(4*c.length);try{c.forEach((v,M)=>o.setValue(R+M*u,v,u===4?"i32":"i64"));let T=o._OrtCreateTensor(or(l),b,w,R,c.length,la(g));T===0&&_e(`Can't create tensor for input/output. session=${i}, index=${n}.`),t.push(T)}finally{o.stackRestore(I)}},bo=async(e,t,r,i,a,n,s=[])=>{var it,ot,Le,We;let o=Ae(),u=o.PTR_SIZE,l=ba.get(e);if(!l)throw new Error(`cannot run inference. invalid session id: ${e}`);let c=l[0],m=l[1],g=l[2],b=l[3],w=l[4],I=l[5],R=[];if(s.length>0){if(b)throw new Error("LoRA adapters are not supported for a session that uses IO binding, e.g. when an output is preferred to be on GPU, or when the WebNN execution provider produces an output.");for(let at of s){let De=An.get(at);if(De===void 0)throw new Error(`cannot run inference. invalid LoRA adapter id: ${at}`);R.push(De)}}let T=t.length,v=i.length,M=0,D=[],P=[],V=[],H=[],J=[],se=o.stackSave(),me=o.stackAlloc(T*u),Oe=o.stackAlloc(T*u),ve=o.stackAlloc(v*u),Ee=o.stackAlloc(v*u);try{for(let ie of s)Ka.set(ie,(Ka.get(ie)??0)+1);[M,D]=Ia(n,R),je("wasm prepareInputOutputTensor");for(let ie=0;ie<T;ie++)await wo(r[ie],P,H,e,m[t[ie]],t[ie],w);for(let ie=0;ie<v;ie++)await wo(a[ie],V,H,e,g[i[ie]],T+i[ie],w);Ze("wasm prepareInputOutputTensor");for(let ie=0;ie<T;ie++)o.setValue(me+ie*u,P[ie],"*"),o.setValue(Oe+ie*u,m[t[ie]],"*");for(let ie=0;ie<v;ie++)o.setValue(ve+ie*u,V[ie],"*"),o.setValue(Ee+ie*u,g[i[ie]],"*");if(b&&!I){let{handle:ie,outputPreferredLocations:Ie,outputPreferredLocationsEncoded:ze}=b;if(m.length!==T)throw new Error(`input count from feeds (${T}) is expected to be always equal to model's input count (${m.length}).`);je("wasm bindInputsOutputs");for(let he=0;he<T;he++){let At=t[he];await o._OrtBindInput(ie,m[At],P[he])!==0&&_e(`Can't bind input[${he}] for session=${e}.`)}for(let he=0;he<v;he++){let At=i[he];(it=a[he])!=null&&it[3]?(J.push(V[he]),o._OrtBindOutput(ie,g[At],V[he],0)!==0&&_e(`Can't bind pre-allocated output[${he}] for session=${e}.`)):o._OrtBindOutput(ie,g[At],0,ze[At])!==0&&_e(`Can't bind output[${he}] to ${Ie[he]} for session=${e}.`)}Ze("wasm bindInputsOutputs"),ba.set(e,[c,m,g,b,w,!0])}(ot=o.jsepOnRunStart)==null||ot.call(o,c),(Le=o.webnnOnRunStart)==null||Le.call(o,c);let at;b?at=await o._OrtRunWithBinding(c,b.handle,v,ve,M):at=await o._OrtRun(c,Oe,me,T,Ee,v,ve,M),at!==0&&_e("failed to call OrtRun().");let De=[],Rt=[];je("wasm ProcessOutputTensor");for(let ie=0;ie<v;ie++){let Ie=Number(o.getValue(ve+ie*u,"*"));if(Ie===V[ie]||J.includes(V[ie])){De.push(a[ie]),Ie!==V[ie]&&o._OrtReleaseTensor(Ie)!==0&&_e("Can't release tensor.");continue}let ze=o.stackSave(),he=o.stackAlloc(4*u),At=!1,Dt,Ct=0;try{o._OrtGetTensorData(Ie,he,he+u,he+2*u,he+3*u)!==0&&_e(`Can't access output tensor data on index ${ie}.`);let qr=u===4?"i32":"i64",Ir=Number(o.getValue(he,qr));Ct=o.getValue(he+u,"*");let nh=o.getValue(he+u*2,"*"),Vg=Number(o.getValue(he+u*3,qr)),_a=[];for(let ir=0;ir<Vg;ir++)_a.push(Number(o.getValue(nh+ir*u,qr)));o._OrtFree(nh)!==0&&_e("Can't free memory for tensor dims.");let va=_a.reduce((ir,Wt)=>ir*Wt,1);Dt=ur(Ir);let zn=b==null?void 0:b.outputPreferredLocations[i[ie]];if(Dt==="string"){if(zn==="gpu-buffer"||zn==="ml-tensor")throw new Error("String tensor is not supported on GPU.");let ir=[];for(let Wt=0;Wt<va;Wt++){let Gi=o.getValue(Ct+Wt*u,"*"),qg=o.getValue(Ct+(Wt+1)*u,"*"),Gg=Wt===va-1?void 0:qg-Gi;ir.push(o.UTF8ToString(Gi,Gg))}De.push([Dt,_a,ir,"cpu"])}else if(zn==="gpu-buffer"&&va>0){let ir=o.jsepGetBuffer;if(!ir)throw new Error('preferredLocation "gpu-buffer" is not supported without using WebGPU.');let Wt=ir(Ct),Gi=jt(Ir,va);if(Gi===void 0||!gr(Dt))throw new Error(`Unsupported data type: ${Dt}`);At=!0,De.push([Dt,_a,{gpuBuffer:Wt,download:o.jsepCreateDownloader(Wt,Gi,Dt),dispose:()=>{o._OrtReleaseTensor(Ie)!==0&&_e("Can't release tensor.")}},"gpu-buffer"])}else if(zn==="ml-tensor"&&va>0){let ir=o.webnnEnsureTensor,Wt=o.webnnIsGraphInputOutputTypeSupported;if(!ir||!Wt)throw new Error('preferredLocation "ml-tensor" is not supported without using WebNN.');if(jt(Ir,va)===void 0||!zi(Dt))throw new Error(`Unsupported data type: ${Dt}`);if(!Wt(e,Dt,!1))throw new Error(`preferredLocation "ml-tensor" for ${Dt} output is not supported by current WebNN Context.`);let Gi=await ir(e,Ct,Ir,_a,!1);At=!0,De.push([Dt,_a,{mlTensor:Gi,download:o.webnnCreateMLTensorDownloader(Ct,Dt),dispose:()=>{o.webnnReleaseTensorId(Ct),o._OrtReleaseTensor(Ie)}},"ml-tensor"])}else if(zn==="ml-tensor-cpu-output"&&va>0){let ir=o.webnnCreateMLTensorDownloader(Ct,Dt)(),Wt=De.length;At=!0,Rt.push((async()=>{let Gi=[Wt,await ir];return o.webnnReleaseTensorId(Ct),o._OrtReleaseTensor(Ie),Gi})()),De.push([Dt,_a,[],"cpu"])}else{let ir=Oi(Dt),Wt=new ir(va);new Uint8Array(Wt.buffer,Wt.byteOffset,Wt.byteLength).set(o.HEAPU8.subarray(Ct,Ct+Wt.byteLength)),De.push([Dt,_a,Wt,"cpu"])}}finally{o.stackRestore(ze),Dt==="string"&&Ct&&o._free(Ct),At||o._OrtReleaseTensor(Ie)}}b&&!w&&(o._OrtClearBoundOutputs(b.handle)!==0&&_e("Can't clear bound outputs."),ba.set(e,[c,m,g,b,w,!1]));for(let[ie,Ie]of await Promise.all(Rt))De[ie][2]=Ie;return Ze("wasm ProcessOutputTensor"),De}finally{(We=o.webnnOnRunEnd)==null||We.call(o,c),o.stackRestore(se),P.forEach(at=>o._OrtReleaseTensor(at)),V.forEach(at=>o._OrtReleaseTensor(at)),H.forEach(at=>o._free(at)),M!==0&&o._OrtReleaseRunOptions(M),D.forEach(at=>o._free(at));for(let at of s){let De=Ka.get(at)-1;De===0?Ka.delete(at):Ka.set(at,De)}}},_o=e=>{let t=Ae(),r=ba.get(e);if(!r)throw new Error("invalid session id");let i=r[0],a=t._OrtEndProfiling(i);a===0&&_e("Can't get an profile file name."),t._OrtFree(a)},vo=e=>{let t=[];for(let r of e){let i=r[2];!Array.isArray(i)&&"buffer"in i&&t.push(i.buffer)}return t}}),$i,kr,ln,Cn,On,as,$o,ns,Za,Xa,Vf,qf,Gf,Wf,jf,Hf,Kf,Zf,Xf,Qf,xo=x(()=>{"use strict";kt(),Ff(),Yt(),li(),Ri(),$i=()=>!!ge.wasm.proxy&&typeof document<"u",ln=!1,Cn=!1,On=!1,ns=new Map,Za=(e,t)=>{let r=ns.get(e);r?r.push(t):ns.set(e,[t])},Xa=()=>{if(ln||!Cn||On||!kr)throw new Error("worker not ready")},Vf=e=>{switch(e.data.type){case"init-wasm":ln=!1,e.data.err?(On=!0,$o[1](e.data.err)):(Cn=!0,$o[0]()),as&&(URL.revokeObjectURL(as),as=void 0);break;case"init-ep":case"copy-from":case"create":case"release":case"run":case"end-profiling":{let t=ns.get(e.data.type);e.data.err?t.shift()[1](e.data.err):t.shift()[0](e.data.out);break}default:}},qf=async()=>{if(!Cn){if(ln)throw new Error("multiple calls to 'initWasm()' detected.");if(On)throw new Error("previous call to 'initWasm()' failed.");if(ln=!0,$i())return new Promise((e,t)=>{kr==null||kr.terminate(),aa().then(([r,i])=>{try{kr=i,kr.onerror=n=>t(n),kr.onmessage=Vf,$o=[e,t];let a={type:"init-wasm",in:ge};if(!a.in.wasm.wasmPaths&&r){let n=ni();n&&(a.in.wasm.wasmPaths=n)}kr.postMessage(a),as=r}catch(a){t(a)}},t)});try{await Wr(ge.wasm),await fo(ge),Cn=!0}catch(e){throw On=!0,e}finally{ln=!1}}},Gf=async e=>{if($i())return Xa(),new Promise((t,r)=>{Za("init-ep",[t,r]);let i={type:"init-ep",in:{epName:e,env:ge}};kr.postMessage(i)});await ho(ge,e)},Wf=async e=>$i()?(Xa(),new Promise((t,r)=>{Za("copy-from",[t,r]);let i={type:"copy-from",in:{buffer:e}};kr.postMessage(i,[e.buffer])})):is(e),jf=async(e,t)=>{if($i()){if(t!=null&&t.preferredOutputLocation)throw new Error('session option "preferredOutputLocation" is not supported for proxy.');return Xa(),new Promise((r,i)=>{Za("create",[r,i]);let a={type:"create",in:{model:e,options:{...t}}},n=[];e instanceof Uint8Array&&n.push(e.buffer),kr.postMessage(a,n)})}else return go(e,t)},Hf=async e=>{if($i())return Xa(),new Promise((t,r)=>{Za("release",[t,r]);let i={type:"release",in:e};kr.postMessage(i)});yo(e)},Kf=async e=>{if($i())throw new Error("LoRA adapter is not supported for proxy.");let t=typeof e=="string"?await Or(e):e;return Lf(t)},Zf=async e=>{if($i())throw new Error("LoRA adapter is not supported for proxy.");Nf(e)},Xf=async(e,t,r,i,a,n,s)=>{if($i()){if(s.length>0)throw new Error("LoRA adapter is not supported for proxy.");if(r.some(o=>o[3]!=="cpu"))throw new Error("input tensor on GPU is not supported for proxy.");if(a.some(o=>o))throw new Error("pre-allocated output tensor is not supported for proxy.");return Xa(),new Promise((o,u)=>{Za("run",[o,u]);let l=r,c={type:"run",in:{sessionId:e,inputIndices:t,inputs:l,outputIndices:i,options:n}};kr.postMessage(c,vo(l))})}else return bo(e,t,r,i,a,n,s)},Qf=async e=>{if($i())return Xa(),new Promise((t,r)=>{Za("end-profiling",[t,r]);let i={type:"end-profiling",in:e};kr.postMessage(i)});_o(e)}}),To,Yf=x(()=>{"use strict";kt(),xo(),To=class{async loadAdapter(e){ut(),this.adapterId=await Kf(e),tt()}async dispose(){return Zf(this.adapterId)}}}),Eo,Jf,eh,Pg=x(()=>{"use strict";kt(),Yf(),xo(),Ce(),Si(),Ri(),Eo=(e,t)=>{switch(e.location){case"cpu":return[e.type,e.dims,e.data,"cpu"];case"gpu-buffer":return[e.type,e.dims,{gpuBuffer:e.gpuBuffer},"gpu-buffer"];case"ml-tensor":return[e.type,e.dims,{mlTensor:e.mlTensor},"ml-tensor"];default:throw new Error(`invalid data location: ${e.location} for ${t()}`)}},Jf=e=>{switch(e[3]){case"cpu":return new St(e[0],e[2],e[1]);case"gpu-buffer":{let t=e[0];if(!gr(t))throw new Error(`not supported data type: ${t} for deserializing GPU tensor`);let{gpuBuffer:r,download:i,dispose:a}=e[2];return St.fromGpuBuffer(r,{dataType:t,dims:e[1],download:i,dispose:a})}case"ml-tensor":{let t=e[0];if(!zi(t))throw new Error(`not supported data type: ${t} for deserializing MLTensor tensor`);let{mlTensor:r,download:i,dispose:a}=e[2];return St.fromMLTensor(r,{dataType:t,dims:e[1],download:i,dispose:a})}default:throw new Error(`invalid data location: ${e[3]}`)}},eh=class{async fetchModelAndCopyToWasmMemory(e){return Wf(await Or(e))}async loadModel(e,t){ut();let r;typeof e=="string"?r=await this.fetchModelAndCopyToWasmMemory(e):r=e,[this.sessionId,this.inputNames,this.outputNames,this.inputMetadata,this.outputMetadata]=await jf(r,t),tt()}async dispose(){return Hf(this.sessionId)}async run(e,t,r,i=[]){ut();let a=i.map(b=>{if(!(b instanceof To))throw new Error("LoRA adapter was not created by the WebAssembly backend.");return b.adapterId}),n=[],s=[];Object.entries(e).forEach(b=>{let w=b[0],I=b[1],R=this.inputNames.indexOf(w);if(R===-1)throw new Error(`invalid input '${w}'`);n.push(I),s.push(R)});let o=[],u=[];Object.entries(t).forEach(b=>{let w=b[0],I=b[1],R=this.outputNames.indexOf(w);if(R===-1)throw new Error(`invalid output '${w}'`);o.push(I),u.push(R)});let l=n.map((b,w)=>Eo(b,()=>`input "${this.inputNames[s[w]]}"`)),c=o.map((b,w)=>b?Eo(b,()=>`output "${this.outputNames[u[w]]}"`):null),m=await Xf(this.sessionId,s,l,u,c,r,a),g={};for(let b=0;b<m.length;b++)g[this.outputNames[u[b]]]=o[b]??Jf(m[b]);return tt(),g}startProfiling(){}endProfiling(){Qf(this.sessionId)}}}),th,Ug=x(()=>{"use strict";th=e=>{if(e!=null&&e.epContextDataRead)throw new Error('session option "epContextDataRead" is not supported by ONNX Runtime Web')}}),rh={};q(rh,{OnnxruntimeWebAssemblyBackend:()=>ko,initializeFlags:()=>So,wasmBackend:()=>ih});var So,ko,ih,Lg=x(()=>{"use strict";kt(),Yf(),xo(),Pg(),Ug(),So=()=>{(typeof ge.wasm.initTimeout!="number"||ge.wasm.initTimeout<0)&&(ge.wasm.initTimeout=0);let e=ge.wasm.simd;if(typeof e!="boolean"&&e!==void 0&&e!=="fixed"&&e!=="relaxed"&&(console.warn(`Property "env.wasm.simd" is set to unknown value "${e}". Reset it to \`false\` and ignore SIMD feature checking.`),ge.wasm.simd=!1),typeof ge.wasm.proxy!="boolean"&&(ge.wasm.proxy=!1),typeof ge.wasm.trace!="boolean"&&(ge.wasm.trace=!1),typeof ge.wasm.numThreads!="number"||!Number.isInteger(ge.wasm.numThreads)||ge.wasm.numThreads<=0)if(typeof self<"u"&&!self.crossOriginIsolated)ge.wasm.numThreads=1;else{let t=typeof navigator>"u"?z("node:os").cpus().length:navigator.hardwareConcurrency;ge.wasm.numThreads=Math.min(4,Math.ceil((t||1)/2))}},ko=class{async init(e){So(),await qf(),await Gf(e)}async createInferenceSessionHandler(e,t){th(t);let r=new eh;return await r.loadModel(e,t),r}async createLoraAdapterHandler(e){let t=new To;return await t.loadAdapter(e),t}},ih=new ko}),ah={};q(ah,{InferenceSession:()=>Ti,LoraAdapter:()=>Dr,TRACE:()=>Ye,TRACE_EVENT_BEGIN:()=>je,TRACE_EVENT_END:()=>Ze,TRACE_FUNC_BEGIN:()=>ut,TRACE_FUNC_END:()=>tt,Tensor:()=>St,default:()=>Fg,env:()=>ge,registerBackend:()=>ue}),kt(),kt(),kt();var Ng="1.31.1",Fg=Ei;{let e=(Lg(),ee(rh)).wasmBackend;ue("webgpu",e,5),ue("webnn",e,5),ue("cpu",e,10),ue("wasm",e,10)}return Object.defineProperty(ge.versions,"web",{value:Ng,enumerable:!0}),ee(ah)})();/**
 * @license
 * Copyright 2021 Google LLC. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 * =============================================================================
 *//**
 * @license
 * Copyright 2020 Google LLC. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 * =============================================================================
 *//**
 * @license
 * Copyright 2019 Google LLC. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 * =============================================================================
 */d.exports=S})(Ao)),Ao.exports}var Qa={},Co={},fh;function Xg(){return fh||(fh=1,Object.defineProperty(Co,"__esModule",{value:!0})),Co}var Pn={},hh;function Qg(){if(hh)return Pn;hh=1;var d;Object.defineProperty(Pn,"__esModule",{value:!0}),Pn.SileroLegacy=void 0;const h=jn();class S{constructor(E,U,N,z,x){this.ortInstance=E,this._session=U,this._h=N,this._c=z,this._sr=x,this.reset_state=()=>{const q=Array(128).fill(0);this._h=new this.ortInstance.Tensor("float32",q,[2,1,64]),this._c=new this.ortInstance.Tensor("float32",q,[2,1,64])},this.process=async q=>{var ue;const ee={input:new this.ortInstance.Tensor("float32",q,[1,q.length]),h:this._h,c:this._c,sr:this._sr},Q=await this._session.run(ee);this._h=Q.hn,this._c=Q.cn;const[Y]=(ue=Q.output)==null?void 0:ue.data;return{notSpeech:1-Y,isSpeech:Y}},this.release=async()=>{await this._session.release(),this._h.dispose(),this._c.dispose(),this._sr.dispose()}}}return Pn.SileroLegacy=S,d=S,S.new=async(O,E)=>{h.log.debug("initializing vad");const U=await E(),N=await O.InferenceSession.create(U),z=new O.Tensor("int64",[16000n]),x=Array(128).fill(0),q=new O.Tensor("float32",x,[2,1,64]),W=new O.Tensor("float32",x,[2,1,64]);return h.log.debug("vad is initialized"),new d(O,N,q,W,z)},Pn}var Un={},mh;function Yg(){if(mh)return Un;mh=1;var d;Object.defineProperty(Un,"__esModule",{value:!0}),Un.Silero=void 0;const h=jn(),S=64;function O(U){const N=Array(256).fill(0);return new U.Tensor("float32",N,[2,1,128])}class E{constructor(N,z,x,q){this._session=N,this._state=z,this._sr=x,this.ortInstance=q,this._context=new Float32Array(S),this.reset_state=()=>{this._state=O(this.ortInstance),this._context=new Float32Array(S)},this.process=async W=>{var ye;const ee=new Float32Array(S+W.length);ee.set(this._context,0),ee.set(W,S),this._context=W.slice(-S);const Y={input:new this.ortInstance.Tensor("float32",ee,[1,ee.length]),state:this._state,sr:this._sr},ae=await this._session.run(Y);if(!ae.stateN)throw new Error("No state from model");if(this._state=ae.stateN,!((ye=ae.output)!=null&&ye.data))throw new Error("No output from model");const ue=ae.output.data[0];if(typeof ue!="number")throw new Error("Weird output data");return{notSpeech:1-ue,isSpeech:ue}},this.release=async()=>{await this._session.release(),this._state.dispose(),this._sr.dispose()}}}return Un.Silero=E,d=E,E.new=async(U,N)=>{h.log.debug("Loading VAD...");const z=await N(),x=await U.InferenceSession.create(z),q=new U.Tensor("int64",[16000n]),W=O(U);return h.log.debug("...finished loading VAD"),new d(x,W,q,U)},Un}var gh;function Wh(){return gh||(gh=1,(function(d){var h=Qa&&Qa.__createBinding||(Object.create?(function(U,N,z,x){x===void 0&&(x=z);var q=Object.getOwnPropertyDescriptor(N,z);(!q||("get"in q?!N.__esModule:q.writable||q.configurable))&&(q={enumerable:!0,get:function(){return N[z]}}),Object.defineProperty(U,x,q)}):(function(U,N,z,x){x===void 0&&(x=z),U[x]=N[z]})),S=Qa&&Qa.__exportStar||function(U,N){for(var z in U)z!=="default"&&!Object.prototype.hasOwnProperty.call(N,z)&&h(N,U,z)};Object.defineProperty(d,"__esModule",{value:!0}),d.Silero=d.SileroLegacy=void 0,S(Xg(),d);var O=Qg();Object.defineProperty(d,"SileroLegacy",{enumerable:!0,get:function(){return O.SileroLegacy}});var E=Yg();Object.defineProperty(d,"Silero",{enumerable:!0,get:function(){return E.Silero}})})(Qa)),Qa}var Ln={},yh;function jh(){if(yh)return Ln;yh=1,Object.defineProperty(Ln,"__esModule",{value:!0}),Ln.Resampler=void 0;const d=jn();class h{constructor(O){this.options=O,this.process=E=>{const U=[];for(const N of E)for(this.inputBuffer.push(N);this.hasEnoughDataForFrame();){const z=this.generateOutputFrame();U.push(z)}return U},O.nativeSampleRate<16e3&&d.log.error("nativeSampleRate is too low. Should have 16000 = targetSampleRate <= nativeSampleRate"),this.inputBuffer=[]}async*stream(O){for(const E of O)for(this.inputBuffer.push(E);this.hasEnoughDataForFrame();)yield this.generateOutputFrame()}hasEnoughDataForFrame(){return this.inputBuffer.length*this.options.targetSampleRate/this.options.nativeSampleRate>=this.options.targetFrameSize}generateOutputFrame(){const O=new Float32Array(this.options.targetFrameSize);let E=0,U=0;for(;E<this.options.targetFrameSize;){let N=0,z=0;for(;U<Math.min(this.inputBuffer.length,(E+1)*this.options.nativeSampleRate/this.options.targetSampleRate);){const x=this.inputBuffer[U];x!==void 0&&(N+=x,z++),U++}O[E]=N/z,E++}return this.inputBuffer=this.inputBuffer.slice(U),O}}return Ln.Resampler=h,Ln}var wh;function Jg(){return wh||(wh=1,(function(d){var h=ji&&ji.__createBinding||(Object.create?(function(Q,Y,ae,ue){ue===void 0&&(ue=ae);var xe=Object.getOwnPropertyDescriptor(Y,ae);(!xe||("get"in xe?!Y.__esModule:xe.writable||xe.configurable))&&(xe={enumerable:!0,get:function(){return Y[ae]}}),Object.defineProperty(Q,ue,xe)}):(function(Q,Y,ae,ue){ue===void 0&&(ue=ae),Q[ue]=Y[ae]})),S=ji&&ji.__setModuleDefault||(Object.create?(function(Q,Y){Object.defineProperty(Q,"default",{enumerable:!0,value:Y})}):function(Q,Y){Q.default=Y}),O=ji&&ji.__importStar||function(Q){if(Q&&Q.__esModule)return Q;var Y={};if(Q!=null)for(var ae in Q)ae!=="default"&&Object.prototype.hasOwnProperty.call(Q,ae)&&h(Y,Q,ae);return S(Y,Q),Y};Object.defineProperty(d,"__esModule",{value:!0}),d.NonRealTimeVAD=d.defaultNonRealTimeVADOptions=void 0;const E=O(Zg()),U=Fh(),N=Jo(),z=eu(),x=gs(),q=Wh(),W=jh();d.defaultNonRealTimeVADOptions={...z.defaultFrameProcessorOptions,modelURL:U.baseAssetPath+"silero_vad_legacy.onnx",modelFetcher:N.defaultModelFetcher};class ee{static async new(Y={}){const ae={...d.defaultNonRealTimeVADOptions,...Y};(0,z.validateOptions)(ae),ae.ortConfig!==void 0&&ae.ortConfig(E);const ue=()=>ae.modelFetcher(ae.modelURL),xe=await q.SileroLegacy.new(E,ue),ye=new z.FrameProcessor(xe.process,xe.reset_state,{positiveSpeechThreshold:ae.positiveSpeechThreshold,negativeSpeechThreshold:ae.negativeSpeechThreshold,redemptionMs:ae.redemptionMs,preSpeechPadMs:ae.preSpeechPadMs,minSpeechMs:ae.minSpeechMs,submitUserSpeechOnPause:ae.submitUserSpeechOnPause},1536/16);return ye.resume(),new this(ue,E,ae,ye)}constructor(Y,ae,ue,xe){this.modelFetcher=Y,this.ort=ae,this.options=ue,this.frameProcessor=xe,this.frameSamples=1536}async*run(Y,ae){const ue={nativeSampleRate:ae,targetSampleRate:16e3,targetFrameSize:this.frameSamples},xe=new W.Resampler(ue);let ye=0,le=0,ce=0;for await(const Ge of xe.stream(Y)){const re=[];await this.frameProcessor.process(Ge,Te=>{re.push(Te)});for(const Te of re)switch(Te.msg){case x.Message.SpeechStart:ye=ce*this.frameSamples/16;break;case x.Message.SpeechEnd:le=(ce+1)*this.frameSamples/16,yield{audio:Te.audio,start:ye,end:le};break}ce++}const be=[];this.frameProcessor.endSegment(Ge=>{be.push(Ge)});for(const Ge of be)switch(Ge.msg){case x.Message.SpeechEnd:yield{audio:Ge.audio,start:ye,end:ce*this.frameSamples/16}}}}d.NonRealTimeVAD=ee})(ji)),ji}var Jr={},bh;function ey(){if(bh)return Jr;bh=1,Object.defineProperty(Jr,"__esModule",{value:!0}),Jr.audioFileToArray=Jr.encodeWAV=Jr.arrayBufferToBase64=Jr.minFramesForTargetMS=void 0;function d(z,x,q=16e3){return Math.ceil(z*q/1e3/x)}Jr.minFramesForTargetMS=d;function h(z){const x=new Uint8Array(z),q=x.byteLength,W=new Array(q);for(let ee=0;ee<q;ee++){const Q=x[ee];if(Q===void 0)break;W[ee]=String.fromCharCode(Q)}return btoa(W.join(""))}Jr.arrayBufferToBase64=h;function S(z,x=3,q=16e3,W=1,ee=32){const Q=ee/8,Y=W*Q,ae=new ArrayBuffer(44+z.length*Q),ue=new DataView(ae);return U(ue,0,"RIFF"),ue.setUint32(4,36+z.length*Q,!0),U(ue,8,"WAVE"),U(ue,12,"fmt "),ue.setUint32(16,16,!0),ue.setUint16(20,x,!0),ue.setUint16(22,W,!0),ue.setUint32(24,q,!0),ue.setUint32(28,q*Y,!0),ue.setUint16(32,Y,!0),ue.setUint16(34,ee,!0),U(ue,36,"data"),ue.setUint32(40,z.length*Q,!0),x===1?E(ue,44,z):O(ue,44,z),ae}Jr.encodeWAV=S;function O(z,x,q){for(let W=0;W<q.length;W++,x+=4)z.setFloat32(x,q[W],!0)}function E(z,x,q){for(let W=0;W<q.length;W++,x+=2){const ee=Math.max(-1,Math.min(1,q[W]));z.setInt16(x,ee<0?ee*32768:ee*32767,!0)}}function U(z,x,q){for(let W=0;W<q.length;W++)z.setUint8(x+W,q.charCodeAt(W))}async function N(z){const x=new OfflineAudioContext(1,1,44100),q=new FileReader;let W=null;if(await new Promise(Y=>{q.addEventListener("loadend",()=>{const ae=q.result;x.decodeAudioData(ae,ue=>{W=ue,x.startRendering().then(()=>{console.log("Rendering completed successfully"),Y()}).catch(xe=>{console.error("Rendering failed: ",xe)})},ue=>{console.log("Error with decoding audio data: ",ue)})}),q.readAsArrayBuffer(z)}),W===null)throw Error("some shit");const ee=W,Q=new Float32Array(ee.length);for(let Y=0;Y<ee.length;Y++)for(let ae=0;ae<ee.numberOfChannels;ae++){const ue=ee.getChannelData(ae)[Y],xe=Q[Y];if(ue===void 0||xe===void 0)throw new Error("sample or out[i] is undefined");Q[Y]=xe+ue}return{audio:Q,sampleRate:ee.sampleRate}}return Jr.audioFileToArray=N,Jr}var Hi={},Oo={exports:{}};/*!
 * ONNX Runtime Web v1.31.1
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License.
 */var _h;function ty(){return _h||(_h=1,(function(d,h){var S=(()=>{var O=Object.defineProperty,E=Object.getOwnPropertyDescriptor,U=Object.getOwnPropertyNames,N=Object.prototype.hasOwnProperty,z=(f=>typeof Gr<"u"?Gr:typeof Proxy<"u"?new Proxy(f,{get:(y,A)=>(typeof Gr<"u"?Gr:y)[A]}):f)(function(f){if(typeof Gr<"u")return Gr.apply(this,arguments);throw Error('Dynamic require of "'+f+'" is not supported')}),x=(f,y,A)=>()=>{if(A)throw A[0];try{return f&&(y=f(f=0)),y}catch($){throw A=[$],$}},q=(f,y)=>{for(var A in y)O(f,A,{get:y[A],enumerable:!0})},W=(f,y,A,$)=>{if(y&&typeof y=="object"||typeof y=="function")for(let k of U(y))!N.call(f,k)&&k!==A&&O(f,k,{get:()=>y[k],enumerable:!($=E(y,k))||$.enumerable});return f},ee=f=>W(O({},"__esModule",{value:!0}),f),Q,Y,ae,ue,xe,ye,le,ce=x(()=>{"use strict";Q=new Map,Y=[],ae=new WeakMap,ue=(f,y,A)=>{if(y&&typeof y.init=="function"&&typeof y.createInferenceSessionHandler=="function"){let $=Q.get(f);if($===void 0)Q.set(f,{backend:y,priority:A});else{if($.priority>A)return;if($.priority===A&&$.backend!==y)throw new Error(`cannot register backend "${f}" using priority ${A}`)}if(A>=0){let k=Y.indexOf(f);k!==-1&&Y.splice(k,1);for(let j=0;j<Y.length;j++)if(Q.get(Y[j]).priority<=A){Y.splice(j,0,f);return}Y.push(f)}return}throw new TypeError("not a valid backend")},xe=async f=>{let y=Q.get(f);if(!y)return"backend not found.";if(y.initialized)return y.backend;if(y.aborted)return y.error;{let A=!!y.initPromise;try{if(!A){let $=y.backend,k=ae.get($);y.initPromise=k?k.then(async()=>$.init(f),async()=>$.init(f)):$.init(f),ae.set($,y.initPromise)}return await y.initPromise,y.initialized=!0,y.backend}catch($){return A||(y.error=`${$}`,y.aborted=!0),y.error}finally{delete y.initPromise}}},ye=async f=>{let y=f.executionProviders||[],A=y.map(K=>typeof K=="string"?K:K.name),$=A.length===0?Y:A,k,j=[],te=new Set;for(let K of $){let X=await xe(K);typeof X=="string"?j.push({name:K,err:X}):(k||(k=X),k===X&&te.add(K))}if(!k)throw new Error(`no available backend found. ERR: ${j.map(K=>`[${K.name}] ${K.err}`).join(", ")}`);for(let{name:K,err:X}of j)A.includes(K)&&console.warn(`removing requested execution provider "${K}" from session options because it is not available: ${X}`);let F=y.filter(K=>te.has(typeof K=="string"?K:K.name));return[k,new Proxy(f,{get:(K,X)=>X==="executionProviders"?F:Reflect.get(K,X)})]},le=async()=>{let f=[];for(let A of Y){if(typeof Q.get(A).backend.createLoraAdapterHandler!="function")continue;let $=await xe(A);if(typeof $!="string")return $;f.push({name:A,err:$})}let y=f.length===0?"":` ERR: ${f.map(A=>`[${A.name}] ${A.err}`).join(", ")}`;throw new Error(`no available backend supports LoRA adapters.${y}`)}}),be=x(()=>{"use strict";ce()}),Ge,re=x(()=>{"use strict";Ge="1.31.1"}),Te,we,et=x(()=>{"use strict";re(),Te="warning",we={wasm:{},webgl:{},webgpu:{},versions:{common:Ge},set logLevel(f){if(f!==void 0){if(typeof f!="string"||["verbose","info","warning","error","fatal"].indexOf(f)===-1)throw new Error(`Unsupported logging level: ${f}`);Te=f}},get logLevel(){return Te}},Object.defineProperty(we,"logLevel",{enumerable:!0})}),ge,Re=x(()=>{"use strict";et(),ge=we}),Ye,Xt,ut,tt,je,Ze,yt=x(()=>{"use strict";et(),Ye=(f,y)=>{(typeof we.trace>"u"?!we.wasm.trace:!we.trace)||console.timeStamp(`${f}::ORT::${y}`)},Xt=(f,y)=>{var k;let A=((k=new Error().stack)==null?void 0:k.split(/\r\n|\r|\n/g))||[],$=!1;for(let j=0;j<A.length;j++){if($&&!A[j].includes("TRACE_FUNC")){let te=`FUNC_${f}::${A[j].trim().split(" ")[1]}`;y&&(te+=`::${y}`),Ye("CPU",te);return}A[j].includes("TRACE_FUNC")&&($=!0)}},ut=f=>{(typeof we.trace>"u"?!we.wasm.trace:!we.trace)||Xt("BEGIN",f)},tt=f=>{(typeof we.trace>"u"?!we.wasm.trace:!we.trace)||Xt("END",f)},je=f=>{(typeof we.trace>"u"?!we.wasm.trace:!we.trace)||console.time(`ORT::${f}`)},Ze=f=>{(typeof we.trace>"u"?!we.wasm.trace:!we.trace)||console.timeEnd(`ORT::${f}`)}}),lr,Ne=x(()=>{"use strict";ce(),yt(),lr=class Hh{constructor(y,A){this.backend=y,this.handler=A}static async create(y){if(ut(),typeof y!="string"&&!(y instanceof Uint8Array))throw new TypeError("Unexpected argument[0]: must be 'path' or 'buffer'.");let A=await le(),$=await A.createLoraAdapterHandler(y);return tt(),new Hh(A,$)}async release(){return this.handler.dispose()}}}),Kt,ri,dr=x(()=>{"use strict";Kt=(f,y)=>{let A=typeof document<"u"?document.createElement("canvas"):new OffscreenCanvas(1,1);A.width=f.dims[3],A.height=f.dims[2];let $=A.getContext("2d");if($!=null){let k,j;(y==null?void 0:y.tensorLayout)!==void 0&&y.tensorLayout==="NHWC"?(k=f.dims[2],j=f.dims[3]):(k=f.dims[3],j=f.dims[2]);let te=(y==null?void 0:y.format)!==void 0?y.format:"RGB",F=y==null?void 0:y.norm,K,X;F===void 0||F.mean===void 0?K=[255,255,255,255]:typeof F.mean=="number"?K=[F.mean,F.mean,F.mean,F.mean]:(K=[F.mean[0],F.mean[1],F.mean[2],0],F.mean[3]!==void 0&&(K[3]=F.mean[3])),F===void 0||F.bias===void 0?X=[0,0,0,0]:typeof F.bias=="number"?X=[F.bias,F.bias,F.bias,F.bias]:(X=[F.bias[0],F.bias[1],F.bias[2],0],F.bias[3]!==void 0&&(X[3]=F.bias[3]));let ne=j*k,de=0,pe=ne,fe=ne*2,ke=-1;te==="RGBA"?(de=0,pe=ne,fe=ne*2,ke=ne*3):te==="RGB"?(de=0,pe=ne,fe=ne*2):te==="RBG"&&(de=0,fe=ne,pe=ne*2);for(let lt=0;lt<j;lt++)for(let Je=0;Je<k;Je++){let Pe=(f.data[de++]-X[0])*K[0],Be=(f.data[pe++]-X[1])*K[1],st=(f.data[fe++]-X[2])*K[2],Ft=ke===-1?255:(f.data[ke++]-X[3])*K[3];$.fillStyle="rgba("+Pe+","+Be+","+st+","+Ft+")",$.fillRect(Je,lt,1,1)}if("toDataURL"in A)return A.toDataURL();throw new Error("toDataURL is not supported")}else throw new Error("Can not access image data")},ri=(f,y)=>{let A=typeof document<"u"?document.createElement("canvas").getContext("2d"):new OffscreenCanvas(1,1).getContext("2d"),$;if(A!=null){let k,j,te;(y==null?void 0:y.tensorLayout)!==void 0&&y.tensorLayout==="NHWC"?(k=f.dims[2],j=f.dims[1],te=f.dims[3]):(k=f.dims[3],j=f.dims[2],te=f.dims[1]);let F=y!==void 0&&y.format!==void 0?y.format:"RGB",K=y==null?void 0:y.norm,X,ne;K===void 0||K.mean===void 0?X=[255,255,255,255]:typeof K.mean=="number"?X=[K.mean,K.mean,K.mean,K.mean]:(X=[K.mean[0],K.mean[1],K.mean[2],255],K.mean[3]!==void 0&&(X[3]=K.mean[3])),K===void 0||K.bias===void 0?ne=[0,0,0,0]:typeof K.bias=="number"?ne=[K.bias,K.bias,K.bias,K.bias]:(ne=[K.bias[0],K.bias[1],K.bias[2],0],K.bias[3]!==void 0&&(ne[3]=K.bias[3]));let de=j*k;if(y!==void 0&&(y.format!==void 0&&te===4&&y.format!=="RGBA"||te===3&&y.format!=="RGB"&&y.format!=="BGR"))throw new Error("Tensor format doesn't match input tensor dims");let pe=4,fe=0,ke=1,lt=2,Je=3,Pe=0,Be=de,st=de*2,Ft=-1;F==="RGBA"?(Pe=0,Be=de,st=de*2,Ft=de*3):F==="RGB"?(Pe=0,Be=de,st=de*2):F==="RBG"&&(Pe=0,st=de,Be=de*2),$=A.createImageData(k,j);for(let yr=0;yr<j*k;fe+=pe,ke+=pe,lt+=pe,Je+=pe,yr++)$.data[fe]=(f.data[Pe++]-ne[0])*X[0],$.data[ke]=(f.data[Be++]-ne[1])*X[1],$.data[lt]=(f.data[st++]-ne[2])*X[2],$.data[Je]=Ft===-1?255:(f.data[Ft++]-ne[3])*X[3]}else throw new Error("Can not access image data");return $}}),nr,Tt,Bt,fr,Cr,hr,ct=x(()=>{"use strict";ii(),nr=(f,y)=>{if(f===void 0)throw new Error("Image buffer must be defined");if(y.height===void 0||y.width===void 0)throw new Error("Image height and width must be defined");if(y.tensorLayout==="NHWC")throw new Error("NHWC Tensor layout is not supported yet");let{height:A,width:$}=y,k=y.norm??{mean:255,bias:0},j,te;typeof k.mean=="number"?j=[k.mean,k.mean,k.mean,k.mean]:j=[k.mean[0],k.mean[1],k.mean[2],k.mean[3]??255],typeof k.bias=="number"?te=[k.bias,k.bias,k.bias,k.bias]:te=[k.bias[0],k.bias[1],k.bias[2],k.bias[3]??0];let F=y.format!==void 0?y.format:"RGBA",K=y.tensorFormat!==void 0&&y.tensorFormat!==void 0?y.tensorFormat:"RGB",X=A*$,ne=K==="RGBA"?new Float32Array(X*4):new Float32Array(X*3),de=4,pe=0,fe=1,ke=2,lt=3,Je=0,Pe=X,Be=X*2,st=-1;F==="RGB"&&(de=3,pe=0,fe=1,ke=2,lt=-1),K==="RGBA"?st=X*3:K==="RBG"?(Je=0,Be=X,Pe=X*2):K==="BGR"&&(Be=0,Pe=X,Je=X*2);for(let Ft=0;Ft<X;Ft++,pe+=de,ke+=de,fe+=de,lt+=de)ne[Je++]=(f[pe]+te[0])/j[0],ne[Pe++]=(f[fe]+te[1])/j[1],ne[Be++]=(f[ke]+te[2])/j[2],st!==-1&&lt!==-1&&(ne[st++]=(f[lt]+te[3])/j[3]);return K==="RGBA"?new wt("float32",ne,[1,4,A,$]):new wt("float32",ne,[1,3,A,$])},Tt=async(f,y)=>{let A=typeof HTMLImageElement<"u"&&f instanceof HTMLImageElement,$=typeof ImageData<"u"&&f instanceof ImageData,k=typeof ImageBitmap<"u"&&f instanceof ImageBitmap,j=typeof f=="string",te,F=y??{},K=()=>{if(typeof document<"u")return document.createElement("canvas");if(typeof OffscreenCanvas<"u")return new OffscreenCanvas(1,1);throw new Error("Canvas is not supported")},X=ne=>typeof HTMLCanvasElement<"u"&&ne instanceof HTMLCanvasElement||ne instanceof OffscreenCanvas?ne.getContext("2d"):null;if(A){let ne=K();ne.width=f.width,ne.height=f.height;let de=X(ne);if(de!=null){let pe=f.height,fe=f.width;if(y!==void 0&&y.resizedHeight!==void 0&&y.resizedWidth!==void 0&&(pe=y.resizedHeight,fe=y.resizedWidth),y!==void 0){if(F=y,y.tensorFormat!==void 0)throw new Error("Image input config format must be RGBA for HTMLImageElement");F.tensorFormat="RGBA",F.height=pe,F.width=fe}else F.tensorFormat="RGBA",F.height=pe,F.width=fe;de.drawImage(f,0,0),te=de.getImageData(0,0,fe,pe).data}else throw new Error("Can not access image data")}else if($){let ne,de;if(y!==void 0&&y.resizedWidth!==void 0&&y.resizedHeight!==void 0?(ne=y.resizedHeight,de=y.resizedWidth):(ne=f.height,de=f.width),y!==void 0&&(F=y),F.format="RGBA",F.height=ne,F.width=de,y!==void 0){let pe=K();pe.width=de,pe.height=ne;let fe=X(pe);if(fe!=null)fe.putImageData(f,0,0),te=fe.getImageData(0,0,de,ne).data;else throw new Error("Can not access image data")}else te=f.data}else if(k){if(y===void 0)throw new Error("Please provide image config with format for Imagebitmap");let ne=K();ne.width=f.width,ne.height=f.height;let de=X(ne);if(de!=null){let pe=f.height,fe=f.width;return de.drawImage(f,0,0,fe,pe),te=de.getImageData(0,0,fe,pe).data,F.height=pe,F.width=fe,nr(te,F)}else throw new Error("Can not access image data")}else{if(j)return new Promise((ne,de)=>{let pe=K(),fe=X(pe);if(!f||!fe)return de();let ke=new Image;ke.crossOrigin="Anonymous",ke.src=f,ke.onload=()=>{pe.width=ke.width,pe.height=ke.height,fe.drawImage(ke,0,0,pe.width,pe.height);let lt=fe.getImageData(0,0,pe.width,pe.height);F.height=pe.height,F.width=pe.width,ne(nr(lt.data,F))}});throw new Error("Input data provided is not supported - aborted tensor creation")}if(te!==void 0)return nr(te,F);throw new Error("Input data provided is not supported - aborted tensor creation")},Bt=(f,y)=>{let{width:A,height:$,download:k,dispose:j}=y,te=[1,$,A,4];return new wt({location:"texture",type:"float32",texture:f,dims:te,download:k,dispose:j})},fr=(f,y)=>{let{dataType:A,dims:$,download:k,dispose:j}=y;return new wt({location:"gpu-buffer",type:A??"float32",gpuBuffer:f,dims:$,download:k,dispose:j})},Cr=(f,y)=>{let{dataType:A,dims:$,download:k,dispose:j}=y;return new wt({location:"ml-tensor",type:A??"float32",mlTensor:f,dims:$,download:k,dispose:j})},hr=(f,y,A)=>new wt({location:"cpu-pinned",type:f,data:y,dims:A??[y.length]})}),vt,Ut,sr,pt,ft=x(()=>{"use strict";vt=new Map([["float32",Float32Array],["uint8",Uint8Array],["int8",Int8Array],["uint16",Uint16Array],["int16",Int16Array],["int32",Int32Array],["bool",Uint8Array],["float64",Float64Array],["uint32",Uint32Array],["int4",Uint8Array],["uint4",Uint8Array]]),Ut=new Map([[Float32Array,"float32"],[Uint8Array,"uint8"],[Int8Array,"int8"],[Uint16Array,"uint16"],[Int16Array,"int16"],[Int32Array,"int32"],[Float64Array,"float64"],[Uint32Array,"uint32"]]),sr=!1,pt=()=>{if(!sr){sr=!0;let f=typeof BigInt64Array<"u"&&BigInt64Array.from,y=typeof BigUint64Array<"u"&&BigUint64Array.from,A=globalThis.Float16Array,$=typeof A<"u"&&A.from;f&&(vt.set("int64",BigInt64Array),Ut.set(BigInt64Array,"int64")),y&&(vt.set("uint64",BigUint64Array),Ut.set(BigUint64Array,"uint64")),$?(vt.set("float16",A),Ut.set(A,"float16")):vt.set("float16",Uint16Array)}}}),Qt,mr,Qi=x(()=>{"use strict";ii(),Qt=f=>{let y=1;for(let A=0;A<f.length;A++){let $=f[A];if(typeof $!="number"||!Number.isSafeInteger($))throw new TypeError(`dims[${A}] must be an integer, got: ${$}`);if($<0)throw new RangeError(`dims[${A}] must be a non-negative integer, got: ${$}`);y*=$}return y},mr=(f,y)=>{switch(f.location){case"cpu":return new wt(f.type,f.data,y);case"cpu-pinned":return new wt({location:"cpu-pinned",data:f.data,type:f.type,dims:y});case"texture":return new wt({location:"texture",texture:f.texture,type:f.type,dims:y});case"gpu-buffer":return new wt({location:"gpu-buffer",gpuBuffer:f.gpuBuffer,type:f.type,dims:y});case"ml-tensor":return new wt({location:"ml-tensor",mlTensor:f.mlTensor,type:f.type,dims:y});default:throw new Error(`tensorReshape: tensor location ${f.location} is not supported`)}}}),wt,ii=x(()=>{"use strict";dr(),ct(),ft(),Qi(),wt=class{constructor(f,y,A){pt();let $,k;if(typeof f=="object"&&"location"in f)switch(this.dataLocation=f.location,$=f.type,k=f.dims,f.location){case"cpu-pinned":{let te=vt.get($);if(!te)throw new TypeError(`unsupported type "${$}" to create tensor from pinned buffer`);if(!(f.data instanceof te))throw new TypeError(`buffer should be of type ${te.name}`);this.cpuData=f.data;break}case"texture":{if($!=="float32")throw new TypeError(`unsupported type "${$}" to create tensor from texture`);this.gpuTextureData=f.texture,this.downloader=f.download,this.disposer=f.dispose;break}case"gpu-buffer":{if($!=="float32"&&$!=="float16"&&$!=="int32"&&$!=="int64"&&$!=="uint32"&&$!=="uint8"&&$!=="bool"&&$!=="uint4"&&$!=="int4")throw new TypeError(`unsupported type "${$}" to create tensor from gpu buffer`);this.gpuBufferData=f.gpuBuffer,this.downloader=f.download,this.disposer=f.dispose;break}case"ml-tensor":{if($!=="float32"&&$!=="float16"&&$!=="int32"&&$!=="int64"&&$!=="uint32"&&$!=="uint64"&&$!=="int8"&&$!=="uint8"&&$!=="bool"&&$!=="uint4"&&$!=="int4")throw new TypeError(`unsupported type "${$}" to create tensor from MLTensor`);this.mlTensorData=f.mlTensor,this.downloader=f.download,this.disposer=f.dispose;break}default:throw new Error(`Tensor constructor: unsupported location '${this.dataLocation}'`)}else{let te,F;if(typeof f=="string")if($=f,F=A,f==="string"){if(!Array.isArray(y))throw new TypeError("A string tensor's data must be a string array.");te=y}else{let K=vt.get(f);if(K===void 0)throw new TypeError(`Unsupported tensor type: ${f}.`);if(Array.isArray(y)){if(f==="float16"&&K===Uint16Array||f==="uint4"||f==="int4")throw new TypeError(`Creating a ${f} tensor from number array is not supported. Please use ${K.name} as data.`);f==="uint64"||f==="int64"?te=K.from(y,BigInt):te=K.from(y)}else if(y instanceof K)te=y;else if(y instanceof Uint8ClampedArray)if(f==="uint8")te=Uint8Array.from(y);else throw new TypeError("A Uint8ClampedArray tensor's data must be type of uint8");else if(f==="float16"&&y instanceof Uint16Array&&K!==Uint16Array)te=new globalThis.Float16Array(y.buffer,y.byteOffset,y.length);else throw new TypeError(`A ${$} tensor's data must be type of ${K}`)}else if(F=y,Array.isArray(f)){if(f.length===0)throw new TypeError("Tensor type cannot be inferred from an empty array.");let K=typeof f[0];if(K==="string")$="string",te=f;else if(K==="boolean")$="bool",te=Uint8Array.from(f);else throw new TypeError(`Invalid element type of data array: ${K}.`)}else if(f instanceof Uint8ClampedArray)$="uint8",te=Uint8Array.from(f);else{let K=Ut.get(f.constructor);if(K===void 0)throw new TypeError(`Unsupported type for tensor data: ${f.constructor}.`);$=K,te=f}if(F===void 0)F=[te.length];else if(!Array.isArray(F))throw new TypeError("A tensor's dims must be a number array");k=F,this.cpuData=te,this.dataLocation="cpu"}let j=Qt(k);if(this.cpuData&&j!==this.cpuData.length&&!(($==="uint4"||$==="int4")&&Math.ceil(j/2)===this.cpuData.length))throw new Error(`Tensor's size(${j}) does not match data length(${this.cpuData.length}).`);this.type=$,this.dims=k,this.size=j}static async fromImage(f,y){return Tt(f,y)}static fromTexture(f,y){return Bt(f,y)}static fromGpuBuffer(f,y){return fr(f,y)}static fromMLTensor(f,y){return Cr(f,y)}static fromPinnedBuffer(f,y,A){return hr(f,y,A)}toDataURL(f){return Kt(this,f)}toImageData(f){return ri(this,f)}get data(){if(this.ensureValid(),!this.cpuData)throw new Error("The data is not on CPU. Use `getData()` to download GPU data to CPU, or use `texture` or `gpuBuffer` property to access the GPU data directly.");return this.cpuData}get location(){return this.dataLocation}get texture(){if(this.ensureValid(),!this.gpuTextureData)throw new Error("The data is not stored as a WebGL texture.");return this.gpuTextureData}get gpuBuffer(){if(this.ensureValid(),!this.gpuBufferData)throw new Error("The data is not stored as a WebGPU buffer.");return this.gpuBufferData}get mlTensor(){if(this.ensureValid(),!this.mlTensorData)throw new Error("The data is not stored as a WebNN MLTensor.");return this.mlTensorData}async getData(f){switch(this.ensureValid(),this.dataLocation){case"cpu":case"cpu-pinned":return this.data;case"texture":case"gpu-buffer":case"ml-tensor":{if(!this.downloader)throw new Error("The current tensor is not created with a specified data downloader.");if(this.isDownloading)throw new Error("The current tensor is being downloaded.");try{this.isDownloading=!0;let y=await this.downloader();return this.downloader=void 0,this.dataLocation="cpu",this.cpuData=y,f&&this.disposer&&(this.disposer(),this.disposer=void 0),y}finally{this.isDownloading=!1}}default:throw new Error(`cannot get data from location: ${this.dataLocation}`)}}dispose(){if(this.isDownloading)throw new Error("The current tensor is being downloaded.");this.disposer&&(this.disposer(),this.disposer=void 0),this.cpuData=void 0,this.gpuTextureData=void 0,this.gpuBufferData=void 0,this.mlTensorData=void 0,this.downloader=void 0,this.isDownloading=void 0,this.dataLocation="none"}ensureValid(){if(this.dataLocation==="none")throw new Error("The tensor is disposed.")}reshape(f){if(this.ensureValid(),this.downloader||this.disposer)throw new Error("Cannot reshape a tensor that owns GPU resource.");return mr(this,f)}}}),St,_r=x(()=>{"use strict";ii(),St=wt}),Yi,Xe=x(()=>{"use strict";ce(),Ne(),_r(),yt(),Yi=class Kh{constructor(y,A){this.handler=y,this.backend=A}async run(y,A,$){ut(),je("InferenceSession.run");let k={},j={};if(typeof y!="object"||y===null||y instanceof St||Array.isArray(y))throw new TypeError("'feeds' must be an object that use input names as keys and OnnxValue as corresponding values.");let te=!0;if(typeof A=="object"){if(A===null)throw new TypeError("Unexpected argument[1]: cannot be null.");if(A instanceof St)throw new TypeError("'fetches' cannot be a Tensor");if(Array.isArray(A)){if(A.length===0)throw new TypeError("'fetches' cannot be an empty array.");te=!1;for(let ne of A){if(typeof ne!="string")throw new TypeError("'fetches' must be a string array or an object.");if(this.outputNames.indexOf(ne)===-1)throw new RangeError(`'fetches' contains invalid output name: ${ne}.`);k[ne]=null}if(typeof $=="object"&&$!==null)j=$;else if(typeof $<"u")throw new TypeError("'options' must be an object.")}else{let ne=!1,de=Object.getOwnPropertyNames(A);for(let pe of this.outputNames)if(de.indexOf(pe)!==-1){let fe=A[pe];(fe===null||fe instanceof St)&&(ne=!0,te=!1,k[pe]=fe)}if(ne){if(typeof $=="object"&&$!==null)j=$;else if(typeof $<"u")throw new TypeError("'options' must be an object.")}else j=A}}else if(typeof A<"u")throw new TypeError("Unexpected argument[1]: must be 'fetches' or 'options'.");for(let ne of this.inputNames)if(typeof y[ne]>"u")throw new Error(`input '${ne}' is missing in 'feeds'.`);if(te)for(let ne of this.outputNames)k[ne]=null;let F;if(j.activeLoraAdapters!==void 0){if(!Array.isArray(j.activeLoraAdapters))throw new TypeError("'activeLoraAdapters' must be an array.");F=j.activeLoraAdapters.map(ne=>{if(!(ne instanceof lr))throw new TypeError("'activeLoraAdapters' must be an array of LoraAdapter objects.");if(ne.backend!==this.backend)throw new Error("LoRA adapter was created by a different backend than the session.");return ne.handler})}let K=await this.handler.run(y,k,j,F),X={};for(let ne in K)if(Object.hasOwnProperty.call(K,ne)){let de=K[ne];de instanceof St?X[ne]=de:X[ne]=new St(de.type,de.data,de.dims)}return Ze("InferenceSession.run"),tt(),X}async release(){return this.handler.dispose()}static async create(y,A,$,k){ut(),je("InferenceSession.create");let j,te={};if(typeof y=="string"){if(j=y,typeof A=="object"&&A!==null)te=A;else if(typeof A<"u")throw new TypeError("'options' must be an object.")}else if(y instanceof Uint8Array){if(j=y,typeof A=="object"&&A!==null)te=A;else if(typeof A<"u")throw new TypeError("'options' must be an object.")}else if(y instanceof ArrayBuffer||typeof SharedArrayBuffer<"u"&&y instanceof SharedArrayBuffer){let ne=y,de=0,pe=y.byteLength;if(typeof A=="object"&&A!==null)te=A;else if(typeof A=="number"){if(de=A,!Number.isSafeInteger(de))throw new RangeError("'byteOffset' must be an integer.");if(de<0||de>=ne.byteLength)throw new RangeError(`'byteOffset' is out of range [0, ${ne.byteLength}).`);if(pe=y.byteLength-de,typeof $=="number"){if(pe=$,!Number.isSafeInteger(pe))throw new RangeError("'byteLength' must be an integer.");if(pe<=0||de+pe>ne.byteLength)throw new RangeError(`'byteLength' is out of range (0, ${ne.byteLength-de}].`);if(typeof k=="object"&&k!==null)te=k;else if(typeof k<"u")throw new TypeError("'options' must be an object.")}else if(typeof $<"u")throw new TypeError("'byteLength' must be a number.")}else if(typeof A<"u")throw new TypeError("'options' must be an object.");j=new Uint8Array(ne,de,pe)}else throw new TypeError("Unexpected argument[0]: must be 'path' or 'buffer'.");let[F,K]=await ye(te),X=await F.createInferenceSessionHandler(j,K);return Ze("InferenceSession.create"),tt(),new Kh(X,F)}startProfiling(){this.handler.startProfiling()}endProfiling(){this.handler.endProfiling()}get inputNames(){return this.handler.inputNames}get outputNames(){return this.handler.outputNames}get inputMetadata(){return this.handler.inputMetadata}get outputMetadata(){return this.handler.outputMetadata}}}),Ti,Ji=x(()=>{"use strict";Xe(),Ti=Yi}),Dr,mn=x(()=>{"use strict";Ne(),Dr=lr}),ai=x(()=>{"use strict"}),gn=x(()=>{"use strict"}),on=x(()=>{"use strict"}),un=x(()=>{"use strict"}),Ei={};q(Ei,{InferenceSession:()=>Ti,LoraAdapter:()=>Dr,TRACE:()=>Ye,TRACE_EVENT_BEGIN:()=>je,TRACE_EVENT_END:()=>Ze,TRACE_FUNC_BEGIN:()=>ut,TRACE_FUNC_END:()=>tt,Tensor:()=>St,env:()=>ge,registerBackend:()=>ue});var kt=x(()=>{"use strict";be(),Re(),Ji(),mn(),_r(),ai(),gn(),yt(),on(),un()}),Si=x(()=>{"use strict"}),Ta={};q(Ta,{default:()=>Ea});var ki,Ii,Ea,yn=x(()=>{"use strict";var f;Pi(),Yt(),li(),ki="ort-wasm-proxy-worker",Ii=((f=globalThis.self)==null?void 0:f.name)===ki,Ii&&(self.onmessage=y=>{let{type:A,in:$}=y.data;try{switch(A){case"init-wasm":Wr($.wasm).then(()=>{da($).then(()=>{postMessage({type:A})},k=>{postMessage({type:A,err:k})})},k=>{postMessage({type:A,err:k})});break;case"init-ep":{let{epName:k,env:j}=$;pa(j,k).then(()=>{postMessage({type:A})},te=>{postMessage({type:A,err:te})});break}case"copy-from":{let{buffer:k}=$,j=Ke(k);postMessage({type:A,out:j});break}case"create":{let{model:k,options:j}=$;er(k,j).then(te=>{postMessage({type:A,out:te})},te=>{postMessage({type:A,err:te})});break}case"release":Bi($),postMessage({type:A});break;case"run":{let{sessionId:k,inputIndices:j,inputs:te,outputIndices:F,options:K}=$;Me(k,j,te,F,new Array(F.length).fill(null),K).then(X=>{X.some(ne=>ne[3]!=="cpu")?postMessage({type:A,err:"Proxy does not support non-cpu tensor location."}):postMessage({type:A,out:X},Di([...te,...X]))},X=>{postMessage({type:A,err:X})});break}case"end-profiling":hi($),postMessage({type:A});break;default:}}catch(k){postMessage({type:A,err:k})}}),Ea=Ii?null:y=>new Worker(y??bt,{type:"classic",name:ki})}),ea,ta,bt,ni,Pr,Ai,ra,si,ia,oi,aa,ui,na,li=x(()=>{"use strict";Si(),ea=typeof location>"u"?void 0:location.origin,ta=()=>{var f,y;return typeof document<"u"?(f=document.currentScript)==null?void 0:f.src:typeof self<"u"?(y=self.location)==null?void 0:y.href:void 0},bt=ta(),ni=()=>{if(bt&&!bt.startsWith("blob:"))return bt.substring(0,bt.lastIndexOf("/")+1)},Pr=(f,y)=>{try{let A=y??bt;return(A?new URL(f,A):new URL(f)).origin===ea}catch{return!1}},Ai=(f,y)=>{let A=y??bt;try{return(A?new URL(f,A):new URL(f)).href}catch{return}},ra=(f,y)=>`${y??"./"}${f}`,si=async f=>{let y=await(await fetch(f,{credentials:"same-origin"})).blob();return URL.createObjectURL(y)},ia=async f=>(await import(f)).default,oi=(yn(),ee(Ta)).default,aa=async()=>{if(!bt)throw new Error("Failed to load proxy worker: cannot determine the script source URL.");if(Pr(bt))return[void 0,oi()];let f=await si(bt);return[f,oi(f)]},ui=void 0,na=async(f,y,A,$)=>{let k=ui&&!(f||y);if(k)if(bt)k=Pr(bt)||$&&!A;else if($&&!A)k=!0;else throw new Error("cannot determine the script source URL.");if(k)return[void 0,ui];{let j="ort-wasm-simd-threaded.mjs",te=f??Ai(j,y),F=A&&te&&!Pr(te,y),K=F?await si(te):te??ra(j,y);return[F?K:void 0,await ia(K)]}}}),di,Ur,vr,pi,sa,Sa,ka,Wr,Ae,Yt=x(()=>{"use strict";li(),Ur=!1,vr=!1,pi=!1,sa=()=>{if(typeof SharedArrayBuffer>"u")return!1;try{return typeof MessageChannel<"u"&&new MessageChannel().port1.postMessage(new SharedArrayBuffer(1)),WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,5,4,1,3,1,1,10,11,1,9,0,65,0,254,16,2,0,26,11]))}catch{return!1}},Sa=()=>{try{return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,10,30,1,28,0,65,0,253,15,253,12,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,253,186,1,26,11]))}catch{return!1}},ka=()=>{try{return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,19,1,17,0,65,1,253,15,65,2,253,15,65,3,253,15,253,147,2,11]))}catch{return!1}},Wr=async f=>{if(Ur)return Promise.resolve();if(vr)throw new Error("multiple calls to 'initializeWebAssembly()' detected.");if(pi)throw new Error("previous call to 'initializeWebAssembly()' failed.");vr=!0;let y=f.initTimeout,A=f.numThreads;if(f.simd!==!1){if(f.simd==="relaxed"){if(!ka())throw new Error("Relaxed WebAssembly SIMD is not supported in the current environment.")}else if(!Sa())throw new Error("WebAssembly SIMD is not supported in the current environment.")}let $=sa();A>1&&!$&&(typeof self<"u"&&!self.crossOriginIsolated&&console.warn("env.wasm.numThreads is set to "+A+", but this will not work unless you enable crossOriginIsolated mode. See https://web.dev/cross-origin-isolation-guide/ for more info."),console.warn("WebAssembly multi-threading is not supported in the current environment. Falling back to single-threading."),f.numThreads=A=1);let k=f.wasmPaths,j=typeof k=="string"?k:void 0,te=k==null?void 0:k.mjs,F=(te==null?void 0:te.href)??te,K=k==null?void 0:k.wasm,X=(K==null?void 0:K.href)??K,ne=f.wasmBinary,[de,pe]=await na(F,j,A>1,!!ne||!!X),fe=!1,ke=[];if(y>0&&ke.push(new Promise(lt=>{setTimeout(()=>{fe=!0,lt()},y)})),ke.push(new Promise((lt,Je)=>{let Pe={numThreads:A};if(ne)Pe.wasmBinary=ne,Pe.locateFile=Be=>Be;else if(X||j)Pe.locateFile=Be=>X??j+Be;else if(F&&F.indexOf("blob:")!==0)Pe.locateFile=Be=>new URL(Be,F).href;else if(de){let Be=ni();Be&&(Pe.locateFile=st=>Be+st)}pe(Pe).then(Be=>{vr=!1,Ur=!0,di=Be,lt(),de&&URL.revokeObjectURL(de)},Be=>{vr=!1,pi=!0,Je(Be)})})),await Promise.race(ke),fe)throw new Error(`WebAssembly backend initializing failed due to timeout: ${y}ms`)},Ae=()=>{if(Ur&&di)return di;throw new Error("WebAssembly is not initialized yet.")}}),$t,jr,_e,Ci=x(()=>{"use strict";Yt(),$t=(f,y)=>{let A=Ae(),$=A.lengthBytesUTF8(f)+1,k=A._malloc($);return A.stringToUTF8(f,k,$),y.push(k),k},jr=(f,y,A,$)=>{if(typeof f=="object"&&f!==null){if(A.has(f))throw new Error("Circular reference in options");A.add(f)}Object.entries(f).forEach(([k,j])=>{let te=y?y+k:k;if(typeof j=="object")jr(j,te+".",A,$);else if(typeof j=="string"||typeof j=="number")$(te,j.toString());else if(typeof j=="boolean")$(te,j?"1":"0");else throw new Error(`Can't handle extra config type: ${typeof j}`)})},_e=f=>{let y=Ae(),A=y.stackSave();try{let $=y.PTR_SIZE,k=y.stackAlloc(2*$);y._OrtGetLastError(k,k+$);let j=Number(y.getValue(k,$===4?"i32":"i64")),te=y.getValue(k+$,"*"),F=te?y.UTF8ToString(te):"";throw new Error(`${f} ERROR_CODE: ${j}, ERROR_MESSAGE: ${F}`)}finally{y.stackRestore(A)}}}),Ia,wn=x(()=>{"use strict";Yt(),Ci(),Ia=(f,y)=>{let A=Ae(),$=0,k=[],j=f||{};try{if((f==null?void 0:f.logSeverityLevel)===void 0)j.logSeverityLevel=2;else if(typeof f.logSeverityLevel!="number"||!Number.isInteger(f.logSeverityLevel)||f.logSeverityLevel<0||f.logSeverityLevel>4)throw new Error(`log severity level is not valid: ${f.logSeverityLevel}`);if((f==null?void 0:f.logVerbosityLevel)===void 0)j.logVerbosityLevel=0;else if(typeof f.logVerbosityLevel!="number"||!Number.isInteger(f.logVerbosityLevel))throw new Error(`log verbosity level is not valid: ${f.logVerbosityLevel}`);(f==null?void 0:f.terminate)===void 0&&(j.terminate=!1);let te=0;(f==null?void 0:f.tag)!==void 0&&(te=$t(f.tag,k)),$=A._OrtCreateRunOptions(j.logSeverityLevel,j.logVerbosityLevel,!!j.terminate,te),$===0&&_e("Can't create run options."),(f==null?void 0:f.extra)!==void 0&&jr(f.extra,"",new WeakSet,(F,K)=>{let X=$t(F,k),ne=$t(K,k);A._OrtAddRunConfigEntry($,X,ne)!==0&&_e(`Can't set a run config entry: ${F} - ${K}.`)});for(let F of y)A._OrtRunOptionsAddActiveLoraAdapter($,F)!==0&&_e("Can't add an active LoRA adapter.");return[$,k]}catch(te){throw $!==0&&A._OrtReleaseRunOptions($),k.forEach(F=>A._free(F)),te}}}),Aa,Ca,oa,Jt,ua,Oa,bn=x(()=>{"use strict";Yt(),Ci(),Aa=f=>{switch(f){case"disabled":return 0;case"basic":return 1;case"extended":return 2;case"layout":return 3;case"all":return 99;default:throw new Error(`unsupported graph optimization level: ${f}`)}},Ca=f=>{switch(f){case"sequential":return 0;case"parallel":return 1;default:throw new Error(`unsupported execution mode: ${f}`)}},oa=f=>{f.extra||(f.extra={}),f.extra.session||(f.extra.session={});let y=f.extra.session;y.use_ort_model_bytes_directly||(y.use_ort_model_bytes_directly="1"),f.executionProviders&&f.executionProviders.some(A=>(typeof A=="string"?A:A.name)==="webgpu")&&(f.enableMemPattern=!1)},Jt=(f,y,A,$)=>{let k=$t(y,$),j=$t(A,$);Ae()._OrtAddSessionConfigEntry(f,k,j)!==0&&_e(`Can't set a session config entry: ${y} - ${A}.`)},ua=async(f,y,A)=>{let $=y.executionProviders;for(let k of $){let j=typeof k=="string"?k:k.name,te=[],F;switch(j){case"webnn":if(j="WEBNN",Jt(f,"session.disable_quant_qdq","1",A),Jt(f,"session.disable_qdq_constant_folding","1",A),typeof k!="string"){let pe=k==null?void 0:k.deviceType;pe&&Jt(f,"deviceType",pe,A)}break;case"webgpu":if(j="JS",typeof k!="string"){let pe=k;if(pe!=null&&pe.preferredLayout){if(pe.preferredLayout!=="NCHW"&&pe.preferredLayout!=="NHWC")throw new Error(`preferredLayout must be either 'NCHW' or 'NHWC': ${pe.preferredLayout}`);Jt(f,"preferredLayout",pe.preferredLayout,A)}}break;case"wasm":case"cpu":continue;default:throw new Error(`not supported execution provider: ${j}`)}let K=te.length,X=0,ne=0;if(K>0){X=Ae()._malloc(K*Ae().PTR_SIZE),A.push(X),ne=Ae()._malloc(K*Ae().PTR_SIZE),A.push(ne);for(let pe=0;pe<K;pe++)Ae().setValue(X+pe*Ae().PTR_SIZE,te[pe][0],"*"),Ae().setValue(ne+pe*Ae().PTR_SIZE,te[pe][1],"*")}let de;if(F===void 0){let pe=$t(j,A);de=await Ae()._OrtAppendExecutionProvider(f,pe,X,ne,K)}de!==0&&_e(`Can't append execution provider: ${j}.`)}},Oa=async f=>{let y=Ae(),A=0,$=[],k=f||{};oa(k);try{let j=Aa(k.graphOptimizationLevel??"all"),te=Ca(k.executionMode??"sequential"),F=typeof k.logId=="string"?$t(k.logId,$):0,K=k.logSeverityLevel??2;if(!Number.isInteger(K)||K<0||K>4)throw new Error(`log severity level is not valid: ${K}`);let X=k.logVerbosityLevel??0;if(!Number.isInteger(X)||X<0||X>4)throw new Error(`log verbosity level is not valid: ${X}`);let ne=typeof k.optimizedModelFilePath=="string"?$t(k.optimizedModelFilePath,$):0;if(A=y._OrtCreateSessionOptions(j,!!k.enableCpuMemArena,!!k.enableMemPattern,te,!!k.enableProfiling,0,F,K,X,ne),A===0&&_e("Can't create session options."),k.executionProviders&&await ua(A,k,$),k.enableGraphCapture!==void 0){if(typeof k.enableGraphCapture!="boolean")throw new Error(`enableGraphCapture must be a boolean value: ${k.enableGraphCapture}`);Jt(A,"enableGraphCapture",k.enableGraphCapture.toString(),$)}if(k.freeDimensionOverrides)for(let[de,pe]of Object.entries(k.freeDimensionOverrides)){if(typeof de!="string")throw new Error(`free dimension override name must be a string: ${de}`);if(typeof pe!="number"||!Number.isInteger(pe)||pe<0)throw new Error(`free dimension override value must be a non-negative integer: ${pe}`);let fe=$t(de,$);y._OrtAddFreeDimensionOverride(A,fe,pe)!==0&&_e(`Can't set a free dimension override: ${de} - ${pe}.`)}return k.extra!==void 0&&jr(k.extra,"",new WeakSet,(de,pe)=>{Jt(A,de,pe,$)}),[A,$]}catch(j){throw A!==0&&y._OrtReleaseSessionOptions(A)!==0&&_e("Can't release session options."),$.forEach(te=>y._free(te)),j}}}),or,ur,jt,Oi,ci,gr,zi,la,Ce=x(()=>{"use strict";or=f=>{switch(f){case"int8":return 3;case"uint8":return 2;case"bool":return 9;case"int16":return 5;case"uint16":return 4;case"int32":return 6;case"uint32":return 12;case"float16":return 10;case"float32":return 1;case"float64":return 11;case"string":return 8;case"int64":return 7;case"uint64":return 13;case"int4":return 22;case"uint4":return 21;default:throw new Error(`unsupported data type: ${f}`)}},ur=f=>{switch(f){case 3:return"int8";case 2:return"uint8";case 9:return"bool";case 5:return"int16";case 4:return"uint16";case 6:return"int32";case 12:return"uint32";case 10:return"float16";case 1:return"float32";case 11:return"float64";case 8:return"string";case 7:return"int64";case 13:return"uint64";case 22:return"int4";case 21:return"uint4";default:throw new Error(`unsupported data type: ${f}`)}},jt=(f,y)=>{let A=[-1,4,1,1,2,2,4,8,-1,1,2,8,4,8,-1,-1,-1,-1,-1,-1,-1,.5,.5][f],$=typeof y=="number"?y:y.reduce((k,j)=>k*j,1);return A>0?Math.ceil($*A):void 0},Oi=f=>{switch(f){case"float16":return typeof Float16Array<"u"?Float16Array:Uint16Array;case"float32":return Float32Array;case"uint8":return Uint8Array;case"int8":return Int8Array;case"uint16":return Uint16Array;case"int16":return Int16Array;case"int32":return Int32Array;case"bool":return Uint8Array;case"float64":return Float64Array;case"uint32":return Uint32Array;case"int64":return BigInt64Array;case"uint64":return BigUint64Array;default:throw new Error(`unsupported type: ${f}`)}},ci=f=>{switch(f){case"verbose":return 0;case"info":return 1;case"warning":return 2;case"error":return 3;case"fatal":return 4;default:throw new Error(`unsupported logging level: ${f}`)}},gr=f=>f==="float32"||f==="float16"||f==="int32"||f==="int64"||f==="uint32"||f==="uint8"||f==="bool"||f==="uint4"||f==="int4",zi=f=>f==="float32"||f==="float16"||f==="int32"||f==="int64"||f==="uint32"||f==="uint64"||f==="int8"||f==="uint8"||f==="bool"||f==="uint4"||f==="int4",la=f=>{switch(f){case"none":return 0;case"cpu":return 1;case"cpu-pinned":return 2;case"texture":return 3;case"gpu-buffer":return 4;case"ml-tensor":return 5;default:throw new Error(`unsupported data location: ${f}`)}}}),Or,Ri=x(()=>{"use strict";Si(),Or=async f=>{if(typeof f=="string"){let y=await fetch(f);if(!y.ok)throw new Error(`failed to load external data file: ${f}`);let A=y.headers.get("Content-Length"),$=A?parseInt(A,10):0;if($<1073741824)return new Uint8Array(await y.arrayBuffer());{if(!y.body)throw new Error(`failed to load external data file: ${f}, no response body.`);let k=y.body.getReader(),j;try{j=new ArrayBuffer($)}catch(F){if(F instanceof RangeError){let K=Math.ceil($/65536);j=new WebAssembly.Memory({initial:K,maximum:K}).buffer}else throw F}let te=0;for(;;){let{done:F,value:K}=await k.read();if(F)break;let X=K.byteLength;new Uint8Array(j,te,X).set(K),te+=X}return new Uint8Array(j,0,$)}}else return f instanceof Blob?new Uint8Array(await f.arrayBuffer()):f instanceof Uint8Array?f:new Uint8Array(f)}}),za,da,pa,Lr,ca,$r,Ke,er,Bi,xr,Z,Tr,Ra,Mi,fi,Me,hi,Di,Pi=x(()=>{"use strict";kt(),wn(),bn(),Ce(),Yt(),Ci(),Ri(),za=(f,y)=>{Ae()._OrtInit(f,y)!==0&&_e("Can't initialize onnxruntime.")},da=async f=>{za(f.wasm.numThreads,ci(f.logLevel))},pa=async(f,y)=>{var $,k;(k=($=Ae()).asyncInit)==null||k.call($);let A=f.webgpu.adapter;if(y==="webgpu"){if(typeof navigator>"u"||!navigator.gpu)throw new Error("WebGPU is not supported in current environment");if(A){if(typeof A.limits!="object"||typeof A.features!="object"||typeof A.requestDevice!="function")throw new Error("Invalid GPU adapter set in `env.webgpu.adapter`. It must be a GPUAdapter object.")}else{let j=f.webgpu.powerPreference;if(j!==void 0&&j!=="low-power"&&j!=="high-performance")throw new Error(`Invalid powerPreference setting: "${j}"`);let te=f.webgpu.forceFallbackAdapter;if(te!==void 0&&typeof te!="boolean")throw new Error(`Invalid forceFallbackAdapter setting: "${te}"`);if(A=await navigator.gpu.requestAdapter({powerPreference:j,forceFallbackAdapter:te}),!A)throw new Error('Failed to get GPU adapter. You may need to enable flag "--enable-unsafe-webgpu" if you are using Chrome.')}}if(y==="webnn"&&(typeof navigator>"u"||!navigator.ml))throw new Error("WebNN is not supported in current environment")},Lr=new Map,ca=f=>{let y=Ae(),A=y.stackSave();try{let $=y.PTR_SIZE,k=y.stackAlloc(2*$);y._OrtGetInputOutputCount(f,k,k+$)!==0&&_e("Can't get session input/output count.");let j=$===4?"i32":"i64";return[Number(y.getValue(k,j)),Number(y.getValue(k+$,j))]}finally{y.stackRestore(A)}},$r=(f,y)=>{let A=Ae(),$=A.stackSave(),k=0;try{let j=A.PTR_SIZE,te=A.stackAlloc(2*j);A._OrtGetInputOutputMetadata(f,y,te,te+j)!==0&&_e("Can't get session input/output metadata.");let F=Number(A.getValue(te,"*"));k=Number(A.getValue(te+j,"*"));let K=A.HEAP32[k/4];if(K===0)return[F,0];let X=A.HEAPU32[k/4+1],ne=[];for(let de=0;de<X;de++){let pe=Number(A.getValue(k+8+de*j,"*"));ne.push(pe!==0?A.UTF8ToString(pe):Number(A.getValue(k+8+(de+X)*j,"*")))}return[F,K,ne]}finally{A.stackRestore($),k!==0&&A._OrtFree(k)}},Ke=f=>{let y=Ae(),A=y._malloc(f.byteLength);if(A===0)throw new Error(`Can't create a session. failed to allocate a buffer of size ${f.byteLength}.`);return y.HEAPU8.set(f,A),[A,f.byteLength]},er=async(f,y)=>{var de,pe,fe;let A,$,k=Ae();Array.isArray(f)?[A,$]=f:f.buffer===k.HEAPU8.buffer?[A,$]=[f.byteOffset,f.byteLength]:[A,$]=Ke(f);let j=0,te=0,F=0,K=[],X=[],ne=[];try{if([te,K]=await Oa(y),(y==null?void 0:y.externalData)&&k.mountExternalData){let ht=[];for(let rt of y.externalData){let Ht=typeof rt=="string"?rt:rt.path,wr=typeof rt=="string"?rt:rt.data;ht.push(Or(wr).then(Zt=>{k.mountExternalData(Ht,Zt)}))}await Promise.all(ht)}for(let ht of(y==null?void 0:y.executionProviders)??[])if((typeof ht=="string"?ht:ht.name)==="webnn"){if(k.shouldTransferToMLTensor=!1,typeof ht!="string"){let rt=ht,Ht=rt==null?void 0:rt.context,wr=rt==null?void 0:rt.gpuDevice,Zt=rt==null?void 0:rt.deviceType,Fi=rt==null?void 0:rt.powerPreference;Ht?k.currentContext=Ht:wr?k.currentContext=await k.webnnCreateMLContext(wr):k.currentContext=await k.webnnCreateMLContext({deviceType:Zt,powerPreference:Fi})}else k.currentContext=await k.webnnCreateMLContext();break}j=await k._OrtCreateSession(A,$,te),(de=k.webgpuOnCreateSession)==null||de.call(k,j),j===0&&_e("Can't create a session."),(pe=k.jsepOnCreateSession)==null||pe.call(k),k.currentContext&&(k.webnnRegisterMLContext(j,k.currentContext),k.currentContext=void 0,k.shouldTransferToMLTensor=!0);let[ke,lt]=ca(j),Je=!!(y!=null&&y.enableGraphCapture),Pe=[],Be=[],st=[],Ft=[],yr=[];for(let ht=0;ht<ke;ht++){let[rt,Ht,wr]=$r(j,ht);rt===0&&_e("Can't get an input name."),X.push(rt);let Zt=k.UTF8ToString(rt);Pe.push(Zt),st.push(Ht===0?{name:Zt,isTensor:!1}:{name:Zt,isTensor:!0,type:ur(Ht),shape:wr})}for(let ht=0;ht<lt;ht++){let[rt,Ht,wr]=$r(j,ht+ke);rt===0&&_e("Can't get an output name."),ne.push(rt);let Zt=k.UTF8ToString(rt);Be.push(Zt),Ft.push(Ht===0?{name:Zt,isTensor:!1}:{name:Zt,isTensor:!0,type:ur(Ht),shape:wr})}return Lr.set(j,[j,X,ne,null,Je,!1]),[j,Pe,Be,st,Ft]}catch(ke){throw X.forEach(lt=>k._OrtFree(lt)),ne.forEach(lt=>k._OrtFree(lt)),F!==0&&k._OrtReleaseBinding(F)!==0&&_e("Can't release IO binding."),j!==0&&k._OrtReleaseSession(j)!==0&&_e("Can't release session."),ke}finally{k._free(A),te!==0&&k._OrtReleaseSessionOptions(te)!==0&&_e("Can't release session options."),K.forEach(ke=>k._free(ke)),(fe=k.unmountExternalData)==null||fe.call(k)}},Bi=f=>{var K,X,ne;let y=Ae(),A=Lr.get(f);if(!A)throw new Error(`cannot release session. invalid session id: ${f}`);let[$,k,j,te,F]=A;te&&(F&&y._OrtClearBoundOutputs(te.handle)!==0&&_e("Can't clear bound outputs."),y._OrtReleaseBinding(te.handle)!==0&&_e("Can't release IO binding.")),(K=y.jsepOnReleaseSession)==null||K.call(y,f),(X=y.webnnOnReleaseSession)==null||X.call(y,f),(ne=y.webgpuOnReleaseSession)==null||ne.call(y,f),k.forEach(de=>y._OrtFree(de)),j.forEach(de=>y._OrtFree(de)),y._OrtReleaseSession($)!==0&&_e("Can't release session."),Lr.delete(f)},xr=new Map,Z=1,Tr=new Map,Ra=f=>{let y=Ae(),A=y._malloc(f.byteLength);if(A===0)throw new Error(`Can't create a LoRA adapter. failed to allocate a buffer of size ${f.byteLength}.`);try{y.HEAPU8.set(f,A);let $=y._OrtCreateLoraAdapter(A,f.byteLength);$===0&&_e("Can't create a LoRA adapter.");let k=Z++;return xr.set(k,$),k}finally{y._free(A)}},Mi=f=>{let y=Ae(),A=xr.get(f);if(A===void 0)throw new Error(`cannot release LoRA adapter. invalid adapter id: ${f}`);if(Tr.has(f))throw new Error(`cannot release LoRA adapter. the adapter is used by a run in progress. adapter id: ${f}`);y._OrtReleaseLoraAdapter(A)!==0&&_e("Can't release LoRA adapter."),xr.delete(f)},fi=async(f,y,A,$,k,j,te=!1)=>{if(!f){y.push(0);return}let F=Ae(),K=F.PTR_SIZE,X=f[0],ne=f[1],de=f[3],pe=de,fe,ke;if(X==="string"&&(de==="gpu-buffer"||de==="ml-tensor"))throw new Error("String tensor is not supported on GPU.");if(te&&de!=="gpu-buffer")throw new Error(`External buffer must be provided for input/output index ${j} when enableGraphCapture is true.`);if(de==="gpu-buffer"){let Pe=f[2].gpuBuffer;ke=jt(or(X),ne);{let Be=F.jsepRegisterBuffer;if(!Be)throw new Error('Tensor location "gpu-buffer" is not supported without using WebGPU.');fe=Be($,j,Pe,ke)}}else if(de==="ml-tensor"){let Pe=f[2].mlTensor;ke=jt(or(X),ne);let Be=F.webnnRegisterMLTensor;if(!Be)throw new Error('Tensor location "ml-tensor" is not supported without using WebNN.');fe=Be($,Pe,or(X),ne)}else{let Pe=f[2];if(Array.isArray(Pe)){ke=K*Pe.length,fe=F._malloc(ke),A.push(fe);for(let Be=0;Be<Pe.length;Be++){if(typeof Pe[Be]!="string")throw new TypeError(`tensor data at index ${Be} is not a string`);F.setValue(fe+Be*K,$t(Pe[Be],A),"*")}}else{let Be=F.webnnIsGraphInput,st=F.webnnIsGraphOutput;if(X!=="string"&&Be&&st){let Ft=F.UTF8ToString(k);if(Be($,Ft)||st($,Ft)){let yr=or(X);ke=jt(yr,ne),pe="ml-tensor";let ht=F.webnnCreateTemporaryTensor,rt=F.webnnUploadTensor;if(!ht||!rt)throw new Error('Tensor location "ml-tensor" is not supported without using WebNN.');let Ht=await ht($,yr,ne);rt(Ht,new Uint8Array(Pe.buffer,Pe.byteOffset,Pe.byteLength)),fe=Ht}else ke=Pe.byteLength,fe=F._malloc(ke),A.push(fe),F.HEAPU8.set(new Uint8Array(Pe.buffer,Pe.byteOffset,ke),fe)}else ke=Pe.byteLength,fe=F._malloc(ke),A.push(fe),F.HEAPU8.set(new Uint8Array(Pe.buffer,Pe.byteOffset,ke),fe)}}let lt=F.stackSave(),Je=F.stackAlloc(4*ne.length);try{ne.forEach((Be,st)=>F.setValue(Je+st*K,Be,K===4?"i32":"i64"));let Pe=F._OrtCreateTensor(or(X),fe,ke,Je,ne.length,la(pe));Pe===0&&_e(`Can't create tensor for input/output. session=${$}, index=${j}.`),y.push(Pe)}finally{F.stackRestore(lt)}},Me=async(f,y,A,$,k,j,te=[])=>{var cr,Na,Fa;let F=Ae(),K=F.PTR_SIZE,X=Lr.get(f);if(!X)throw new Error(`cannot run inference. invalid session id: ${f}`);let ne=X[0],de=X[1],pe=X[2],fe=X[3],ke=X[4],lt=X[5],Je=[];if(te.length>0){if(fe)throw new Error("LoRA adapters are not supported for a session that uses IO binding, e.g. when an output is preferred to be on GPU, or when the WebNN execution provider produces an output.");for(let zt of te){let qt=xr.get(zt);if(qt===void 0)throw new Error(`cannot run inference. invalid LoRA adapter id: ${zt}`);Je.push(qt)}}let Pe=y.length,Be=$.length,st=0,Ft=[],yr=[],ht=[],rt=[],Ht=[],wr=F.stackSave(),Zt=F.stackAlloc(Pe*K),Fi=F.stackAlloc(Pe*K),ma=F.stackAlloc(Be*K),La=F.stackAlloc(Be*K);try{for(let p of te)Tr.set(p,(Tr.get(p)??0)+1);[st,Ft]=Ia(j,Je),je("wasm prepareInputOutputTensor");for(let p=0;p<Pe;p++)await fi(A[p],yr,rt,f,de[y[p]],y[p],ke);for(let p=0;p<Be;p++)await fi(k[p],ht,rt,f,pe[$[p]],Pe+$[p],ke);Ze("wasm prepareInputOutputTensor");for(let p=0;p<Pe;p++)F.setValue(Zt+p*K,yr[p],"*"),F.setValue(Fi+p*K,de[y[p]],"*");for(let p=0;p<Be;p++)F.setValue(ma+p*K,ht[p],"*"),F.setValue(La+p*K,pe[$[p]],"*");(cr=F.jsepOnRunStart)==null||cr.call(F,ne),(Na=F.webnnOnRunStart)==null||Na.call(F,ne);let zt;zt=await F._OrtRun(ne,Fi,Zt,Pe,La,Be,ma,st),zt!==0&&_e("failed to call OrtRun().");let qt=[],ga=[];je("wasm ProcessOutputTensor");for(let p=0;p<Be;p++){let _=Number(F.getValue(ma+p*K,"*"));if(_===ht[p]||Ht.includes(ht[p])){qt.push(k[p]),_!==ht[p]&&F._OrtReleaseTensor(_)!==0&&_e("Can't release tensor.");continue}let B=F.stackSave(),C=F.stackAlloc(4*K),L=!1,G,oe=0;try{F._OrtGetTensorData(_,C,C+K,C+2*K,C+3*K)!==0&&_e(`Can't access output tensor data on index ${p}.`);let Se=K===4?"i32":"i64",Ue=Number(F.getValue(C,Se));oe=F.getValue(C+K,"*");let Qe=F.getValue(C+K*2,"*"),mt=Number(F.getValue(C+K*3,Se)),Lt=[];for(let Nt=0;Nt<mt;Nt++)Lt.push(Number(F.getValue(Qe+Nt*K,Se)));F._OrtFree(Qe)!==0&&_e("Can't free memory for tensor dims.");let Gt=Lt.reduce((Nt,It)=>Nt*It,1);G=ur(Ue);let tr=fe==null?void 0:fe.outputPreferredLocations[$[p]];if(G==="string"){if(tr==="gpu-buffer"||tr==="ml-tensor")throw new Error("String tensor is not supported on GPU.");let Nt=[];for(let It=0;It<Gt;It++){let Sr=F.getValue(oe+It*K,"*"),ya=F.getValue(oe+(It+1)*K,"*"),Hn=It===Gt-1?void 0:ya-Sr;Nt.push(F.UTF8ToString(Sr,Hn))}qt.push([G,Lt,Nt,"cpu"])}else if(tr==="gpu-buffer"&&Gt>0){let Nt=F.jsepGetBuffer;if(!Nt)throw new Error('preferredLocation "gpu-buffer" is not supported without using WebGPU.');let It=Nt(oe),Sr=jt(Ue,Gt);if(Sr===void 0||!gr(G))throw new Error(`Unsupported data type: ${G}`);L=!0,qt.push([G,Lt,{gpuBuffer:It,download:F.jsepCreateDownloader(It,Sr,G),dispose:()=>{F._OrtReleaseTensor(_)!==0&&_e("Can't release tensor.")}},"gpu-buffer"])}else if(tr==="ml-tensor"&&Gt>0){let Nt=F.webnnEnsureTensor,It=F.webnnIsGraphInputOutputTypeSupported;if(!Nt||!It)throw new Error('preferredLocation "ml-tensor" is not supported without using WebNN.');if(jt(Ue,Gt)===void 0||!zi(G))throw new Error(`Unsupported data type: ${G}`);if(!It(f,G,!1))throw new Error(`preferredLocation "ml-tensor" for ${G} output is not supported by current WebNN Context.`);let Sr=await Nt(f,oe,Ue,Lt,!1);L=!0,qt.push([G,Lt,{mlTensor:Sr,download:F.webnnCreateMLTensorDownloader(oe,G),dispose:()=>{F.webnnReleaseTensorId(oe),F._OrtReleaseTensor(_)}},"ml-tensor"])}else if(tr==="ml-tensor-cpu-output"&&Gt>0){let Nt=F.webnnCreateMLTensorDownloader(oe,G)(),It=qt.length;L=!0,ga.push((async()=>{let Sr=[It,await Nt];return F.webnnReleaseTensorId(oe),F._OrtReleaseTensor(_),Sr})()),qt.push([G,Lt,[],"cpu"])}else{let Nt=Oi(G),It=new Nt(Gt);new Uint8Array(It.buffer,It.byteOffset,It.byteLength).set(F.HEAPU8.subarray(oe,oe+It.byteLength)),qt.push([G,Lt,It,"cpu"])}}finally{F.stackRestore(B),G==="string"&&oe&&F._free(oe),L||F._OrtReleaseTensor(_)}}fe&&!ke&&(F._OrtClearBoundOutputs(fe.handle)!==0&&_e("Can't clear bound outputs."),Lr.set(f,[ne,de,pe,fe,ke,!1]));for(let[p,_]of await Promise.all(ga))qt[p][2]=_;return Ze("wasm ProcessOutputTensor"),qt}finally{(Fa=F.webnnOnRunEnd)==null||Fa.call(F,ne),F.stackRestore(wr),yr.forEach(zt=>F._OrtReleaseTensor(zt)),ht.forEach(zt=>F._OrtReleaseTensor(zt)),rt.forEach(zt=>F._free(zt)),st!==0&&F._OrtReleaseRunOptions(st),Ft.forEach(zt=>F._free(zt));for(let zt of te){let qt=Tr.get(zt)-1;qt===0?Tr.delete(zt):Tr.set(zt,qt)}}},hi=f=>{let y=Ae(),A=Lr.get(f);if(!A)throw new Error("invalid session id");let $=A[0],k=y._OrtEndProfiling($);k===0&&_e("Can't get an profile file name."),y._OrtFree(k)},Di=f=>{let y=[];for(let A of f){let $=A[2];!Array.isArray($)&&"buffer"in $&&y.push($.buffer)}return y}}),pr,Vt,Nr,Hr,Kr,mi,Fr,Zr,zr,Er,Ba,Xr,fa,Ui,Ma,Li,qe,Rr,gi,Ve,yi=x(()=>{"use strict";kt(),Pi(),Yt(),li(),Ri(),pr=()=>!!ge.wasm.proxy&&typeof document<"u",Nr=!1,Hr=!1,Kr=!1,Zr=new Map,zr=(f,y)=>{let A=Zr.get(f);A?A.push(y):Zr.set(f,[y])},Er=()=>{if(Nr||!Hr||Kr||!Vt)throw new Error("worker not ready")},Ba=f=>{switch(f.data.type){case"init-wasm":Nr=!1,f.data.err?(Kr=!0,Fr[1](f.data.err)):(Hr=!0,Fr[0]()),mi&&(URL.revokeObjectURL(mi),mi=void 0);break;case"init-ep":case"copy-from":case"create":case"release":case"run":case"end-profiling":{let y=Zr.get(f.data.type);f.data.err?y.shift()[1](f.data.err):y.shift()[0](f.data.out);break}default:}},Xr=async()=>{if(!Hr){if(Nr)throw new Error("multiple calls to 'initWasm()' detected.");if(Kr)throw new Error("previous call to 'initWasm()' failed.");if(Nr=!0,pr())return new Promise((f,y)=>{Vt==null||Vt.terminate(),aa().then(([A,$])=>{try{Vt=$,Vt.onerror=j=>y(j),Vt.onmessage=Ba,Fr=[f,y];let k={type:"init-wasm",in:ge};if(!k.in.wasm.wasmPaths&&A){let j=ni();j&&(k.in.wasm.wasmPaths=j)}Vt.postMessage(k),mi=A}catch(k){y(k)}},y)});try{await Wr(ge.wasm),await da(ge),Hr=!0}catch(f){throw Kr=!0,f}finally{Nr=!1}}},fa=async f=>{if(pr())return Er(),new Promise((y,A)=>{zr("init-ep",[y,A]);let $={type:"init-ep",in:{epName:f,env:ge}};Vt.postMessage($)});await pa(ge,f)},Ui=async f=>pr()?(Er(),new Promise((y,A)=>{zr("copy-from",[y,A]);let $={type:"copy-from",in:{buffer:f}};Vt.postMessage($,[f.buffer])})):Ke(f),Ma=async(f,y)=>{if(pr()){if(y!=null&&y.preferredOutputLocation)throw new Error('session option "preferredOutputLocation" is not supported for proxy.');return Er(),new Promise((A,$)=>{zr("create",[A,$]);let k={type:"create",in:{model:f,options:{...y}}},j=[];f instanceof Uint8Array&&j.push(f.buffer),Vt.postMessage(k,j)})}else return er(f,y)},Li=async f=>{if(pr())return Er(),new Promise((y,A)=>{zr("release",[y,A]);let $={type:"release",in:f};Vt.postMessage($)});Bi(f)},qe=async f=>{if(pr())throw new Error("LoRA adapter is not supported for proxy.");let y=typeof f=="string"?await Or(f):f;return Ra(y)},Rr=async f=>{if(pr())throw new Error("LoRA adapter is not supported for proxy.");Mi(f)},gi=async(f,y,A,$,k,j,te)=>{if(pr()){if(te.length>0)throw new Error("LoRA adapter is not supported for proxy.");if(A.some(F=>F[3]!=="cpu"))throw new Error("input tensor on GPU is not supported for proxy.");if(k.some(F=>F))throw new Error("pre-allocated output tensor is not supported for proxy.");return Er(),new Promise((F,K)=>{zr("run",[F,K]);let X=A,ne={type:"run",in:{sessionId:f,inputIndices:y,inputs:X,outputIndices:$,options:j}};Vt.postMessage(ne,Di(X))})}else return Me(f,y,A,$,k,j,te)},Ve=async f=>{if(pr())return Er(),new Promise((y,A)=>{zr("end-profiling",[y,A]);let $={type:"end-profiling",in:f};Vt.postMessage($)});hi(f)}}),Fe,Ni=x(()=>{"use strict";kt(),yi(),Fe=class{async loadAdapter(f){ut(),this.adapterId=await qe(f),tt()}async dispose(){return Rr(this.adapterId)}}}),wi,ha,Da,Pa=x(()=>{"use strict";kt(),Ni(),yi(),Ce(),Si(),Ri(),wi=(f,y)=>{switch(f.location){case"cpu":return[f.type,f.dims,f.data,"cpu"];case"gpu-buffer":return[f.type,f.dims,{gpuBuffer:f.gpuBuffer},"gpu-buffer"];case"ml-tensor":return[f.type,f.dims,{mlTensor:f.mlTensor},"ml-tensor"];default:throw new Error(`invalid data location: ${f.location} for ${y()}`)}},ha=f=>{switch(f[3]){case"cpu":return new St(f[0],f[2],f[1]);case"gpu-buffer":{let y=f[0];if(!gr(y))throw new Error(`not supported data type: ${y} for deserializing GPU tensor`);let{gpuBuffer:A,download:$,dispose:k}=f[2];return St.fromGpuBuffer(A,{dataType:y,dims:f[1],download:$,dispose:k})}case"ml-tensor":{let y=f[0];if(!zi(y))throw new Error(`not supported data type: ${y} for deserializing MLTensor tensor`);let{mlTensor:A,download:$,dispose:k}=f[2];return St.fromMLTensor(A,{dataType:y,dims:f[1],download:$,dispose:k})}default:throw new Error(`invalid data location: ${f[3]}`)}},Da=class{async fetchModelAndCopyToWasmMemory(f){return Ui(await Or(f))}async loadModel(f,y){ut();let A;typeof f=="string"?A=await this.fetchModelAndCopyToWasmMemory(f):A=f,[this.sessionId,this.inputNames,this.outputNames,this.inputMetadata,this.outputMetadata]=await Ma(A,y),tt()}async dispose(){return Li(this.sessionId)}async run(f,y,A,$=[]){ut();let k=$.map(fe=>{if(!(fe instanceof Fe))throw new Error("LoRA adapter was not created by the WebAssembly backend.");return fe.adapterId}),j=[],te=[];Object.entries(f).forEach(fe=>{let ke=fe[0],lt=fe[1],Je=this.inputNames.indexOf(ke);if(Je===-1)throw new Error(`invalid input '${ke}'`);j.push(lt),te.push(Je)});let F=[],K=[];Object.entries(y).forEach(fe=>{let ke=fe[0],lt=fe[1],Je=this.outputNames.indexOf(ke);if(Je===-1)throw new Error(`invalid output '${ke}'`);F.push(lt),K.push(Je)});let X=j.map((fe,ke)=>wi(fe,()=>`input "${this.inputNames[te[ke]]}"`)),ne=F.map((fe,ke)=>fe?wi(fe,()=>`output "${this.outputNames[K[ke]]}"`):null),de=await gi(this.sessionId,te,X,K,ne,A,k),pe={};for(let fe=0;fe<de.length;fe++)pe[this.outputNames[K[fe]]]=F[fe]??ha(de[fe]);return tt(),pe}startProfiling(){}endProfiling(){Ve(this.sessionId)}}}),He,xt=x(()=>{"use strict";He=f=>{if(f!=null&&f.epContextDataRead)throw new Error('session option "epContextDataRead" is not supported by ONNX Runtime Web')}}),Vr={};q(Vr,{OnnxruntimeWebAssemblyBackend:()=>Ot,initializeFlags:()=>bi,wasmBackend:()=>Mt});var bi,Ot,Mt,$e=x(()=>{"use strict";kt(),Ni(),yi(),Pa(),xt(),bi=()=>{(typeof ge.wasm.initTimeout!="number"||ge.wasm.initTimeout<0)&&(ge.wasm.initTimeout=0);let f=ge.wasm.simd;if(typeof f!="boolean"&&f!==void 0&&f!=="fixed"&&f!=="relaxed"&&(console.warn(`Property "env.wasm.simd" is set to unknown value "${f}". Reset it to \`false\` and ignore SIMD feature checking.`),ge.wasm.simd=!1),typeof ge.wasm.proxy!="boolean"&&(ge.wasm.proxy=!1),typeof ge.wasm.trace!="boolean"&&(ge.wasm.trace=!1),typeof ge.wasm.numThreads!="number"||!Number.isInteger(ge.wasm.numThreads)||ge.wasm.numThreads<=0)if(typeof self<"u"&&!self.crossOriginIsolated)ge.wasm.numThreads=1;else{let y=typeof navigator>"u"?z("node:os").cpus().length:navigator.hardwareConcurrency;ge.wasm.numThreads=Math.min(4,Math.ceil((y||1)/2))}},Ot=class{async init(f){bi(),await Xr(),await fa(f)}async createInferenceSessionHandler(f,y){He(y);let A=new Da;return await A.loadModel(f,y),A}async createLoraAdapterHandler(f){let y=new Fe;return await y.loadAdapter(f),y}},Mt=new Ot}),_t={};q(_t,{InferenceSession:()=>Ti,LoraAdapter:()=>Dr,TRACE:()=>Ye,TRACE_EVENT_BEGIN:()=>je,TRACE_EVENT_END:()=>Ze,TRACE_FUNC_BEGIN:()=>ut,TRACE_FUNC_END:()=>tt,Tensor:()=>St,default:()=>_i,env:()=>ge,registerBackend:()=>ue}),kt(),kt(),kt();var Ua="1.31.1",_i=Ei;{let f=($e(),ee(Vr)).wasmBackend;ue("cpu",f,10),ue("wasm",f,10)}return Object.defineProperty(ge.versions,"web",{value:Ua,enumerable:!0}),ee(_t)})();d.exports=S})(Oo)),Oo.exports}var vh;function ry(){return vh||(vh=1,(function(d){var h=Hi&&Hi.__createBinding||(Object.create?(function(le,ce,be,Ge){Ge===void 0&&(Ge=be);var re=Object.getOwnPropertyDescriptor(ce,be);(!re||("get"in re?!ce.__esModule:re.writable||re.configurable))&&(re={enumerable:!0,get:function(){return ce[be]}}),Object.defineProperty(le,Ge,re)}):(function(le,ce,be,Ge){Ge===void 0&&(Ge=be),le[Ge]=ce[be]})),S=Hi&&Hi.__setModuleDefault||(Object.create?(function(le,ce){Object.defineProperty(le,"default",{enumerable:!0,value:ce})}):function(le,ce){le.default=ce}),O=Hi&&Hi.__importStar||function(le){if(le&&le.__esModule)return le;var ce={};if(le!=null)for(var be in le)be!=="default"&&Object.prototype.hasOwnProperty.call(le,be)&&h(ce,le,be);return S(ce,le),ce};Object.defineProperty(d,"__esModule",{value:!0}),d.MicVAD=d.getDefaultRealTimeVADOptions=d.ort=d.DEFAULT_MODEL=void 0;const E=O(ty()),U=Jo(),N=eu(),z=jn(),x=gs(),q=Wh(),W=jh();d.DEFAULT_MODEL="legacy",d.ort=E;const ee="vad.worklet.bundle.min.js",Q={legacy:"silero_vad_legacy.onnx",v5:"silero_vad_v5.onnx",v6:"silero_vad_v6.onnx"},Y=le=>({...N.defaultFrameProcessorOptions,onFrameProcessed:()=>{},onVADMisfire:()=>{z.log.debug("VAD misfire")},onSpeechStart:()=>{z.log.debug("Detected speech start")},onSpeechEnd:()=>{z.log.debug("Detected speech end")},onSpeechRealStart:()=>{z.log.debug("Detected real speech start")},baseAssetPath:"./",onnxWASMBasePath:"./",model:le,workletOptions:{},getStream:async()=>await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:!0,autoGainControl:!0,noiseSuppression:!0}}),pauseStream:async ce=>{ce.getTracks().forEach(be=>{be.stop()})},resumeStream:async()=>await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:!0,autoGainControl:!0,noiseSuppression:!0}}),ortConfig:ce=>{ce.env.logLevel="error"},startOnLoad:!0,processorType:"auto"});d.getDefaultRealTimeVADOptions=Y;const ae=le=>"audioWorklet"in le&&typeof AudioWorkletNode=="function"?"AudioWorklet":"ScriptProcessor";async function ue(le,ce,be,Ge,re){await be.audioWorklet.addModule(le),ce.processorOptions={...ce.processorOptions??{},frameSamples:Ge};const Te=new AudioWorkletNode(be,"vad-helper-worklet",ce);return Te.port.onmessage=async we=>{const et=we.data;if(!(typeof et=="object"&&et&&"message"in et)){console.error("Invalid message event",et);return}switch(et.message){case x.Message.AudioFrame:{if(!("data"in et&&et.data instanceof ArrayBuffer)){console.log("Audio frame message has no data");return}const ge=new Float32Array(et.data);await re(ge);break}}},Te}async function xe(le,ce,be){const Ge=new W.Resampler({nativeSampleRate:le.sampleRate,targetSampleRate:16e3,targetFrameSize:ce});z.log.debug("using script processor");const Te=le.createScriptProcessor(4096,1,1);let we=!1;return Te.onaudioprocess=async et=>{if(!we){we=!0;try{const ge=et.inputBuffer.getChannelData(0);et.outputBuffer.getChannelData(0).fill(0);const Ye=Ge.process(ge);for(const Xt of Ye)await be(Xt)}catch(ge){console.error("Error processing audio:",ge)}finally{we=!1}}},Te.connect(le.destination),Te}class ye{constructor(ce,be,Ge,re,Te=!1,we=null,et=null,ge=null,Re=null,Ye=null,Xt=null,ut="uninitialized",tt=!1){this.options=ce,this.frameProcessor=be,this.model=Ge,this.frameSamples=re,this.listening=Te,this.errored=we,this._stream=et,this._audioContext=ge,this._vadNode=Re,this._mediaStreamAudioSourceNode=Ye,this._audioProcessorAdapterType=Xt,this.initializationState=ut,this.ownsAudioContext=tt,this.getAudioInstances=()=>{if(this._stream===null||this._audioContext===null||this._vadNode==null||this._mediaStreamAudioSourceNode==null)throw new Error("MicVAD has null stream, audio context, or processor adapter");return{stream:this._stream,audioContext:this._audioContext,vadNode:this._vadNode,mediaStreamAudioSourceNode:this._mediaStreamAudioSourceNode}},this.setErrored=je=>{this.initializationState="errored",this.errored=je},this.start=async()=>{switch(this.initializationState){case"uninitialized":{z.log.debug("initializing micVAD"),this.initializationState="initializing",this.frameProcessor.resume();try{this._stream=await this.options.getStream()}catch(je){throw je instanceof Error?this.setErrored(je.message):this.setErrored(String(je)),je}if(this.options.audioContext?(console.log("using custom audio context"),this._audioContext=this.options.audioContext):(console.log("using default audio context"),this._audioContext=new AudioContext,this.ownsAudioContext=!0),!this._audioContext)throw this.setErrored("Audio context is null"),Error("Audio context is null");switch(this._audioProcessorAdapterType=this.options.processorType=="auto"?ae(this._audioContext):this.options.processorType,this._audioProcessorAdapterType){case"AudioWorklet":this._vadNode=await ue(this.options.baseAssetPath+ee,this.options.workletOptions,this._audioContext,this.frameSamples,this.processFrame);break;case"ScriptProcessor":this._vadNode=await xe(this._audioContext,this.frameSamples,this.processFrame);break;default:throw new Error(`Unsupported audio processor adapter type: ${this._audioProcessorAdapterType}`)}this._mediaStreamAudioSourceNode=new MediaStreamAudioSourceNode(this._audioContext,{mediaStream:this._stream}),this._mediaStreamAudioSourceNode.connect(this._vadNode),z.log.debug("started micVAD"),this.listening=!0,this.initializationState="initialized";break}case"initializing":{z.log.warn("start called while initializing");break}case"initialized":{if(this.listening)return;this.listening=!0,this.frameProcessor.resume();const{stream:je,audioContext:Ze,vadNode:yt}=this.getAudioInstances();this._stream=await this.options.resumeStream(je);const lr=new MediaStreamAudioSourceNode(Ze,{mediaStream:this._stream});this._mediaStreamAudioSourceNode=lr,lr.connect(yt);break}case"destroyed":{z.log.warn("start called after destroyed");break}case"errored":{z.log.error("start called after errored");break}default:{z.log.warn("weird initialization state");break}}},this.pause=async()=>{if(!this.listening)return;this.listening=!1;const{stream:je,mediaStreamAudioSourceNode:Ze}=this.getAudioInstances();await this.options.pauseStream(je),Ze.disconnect(),this.frameProcessor.pause(this.handleFrameProcessorEvent)},this.destroy=async()=>{var Ze;z.log.debug("destroy called"),this.initializationState="destroyed";const{vadNode:je}=this.getAudioInstances();je instanceof AudioWorkletNode&&je.port.postMessage(x.Message.SpeechStop),this.listening&&await this.pause(),await this.model.release(),this.ownsAudioContext&&await((Ze=this._audioContext)==null?void 0:Ze.close())},this.setOptions=je=>{this.frameProcessor.setOptions(je)},this.processFrame=async je=>{await this.frameProcessor.process(je,this.handleFrameProcessorEvent)},this.handleFrameProcessorEvent=je=>{switch(je.msg){case x.Message.FrameProcessed:this.options.onFrameProcessed(je.probs,je.frame);break;case x.Message.SpeechStart:this.options.onSpeechStart();break;case x.Message.SpeechRealStart:this.options.onSpeechRealStart();break;case x.Message.VADMisfire:this.options.onVADMisfire();break;case x.Message.SpeechEnd:this.options.onSpeechEnd(je.audio);break}}}static async new(ce={}){const be={...(0,d.getDefaultRealTimeVADOptions)(ce.model??d.DEFAULT_MODEL),...ce};(0,N.validateOptions)(be),d.ort.env.wasm.wasmPaths=be.onnxWASMBasePath,be.ortConfig!==void 0&&be.ortConfig(d.ort);const Ge=be.baseAssetPath+Q[be.model],re=be.model==="legacy"?q.SileroLegacy.new:q.Silero.new;let Te;try{Te=await re(d.ort,()=>(0,U.defaultModelFetcher)(Ge))}catch(Ye){throw console.error(`Encountered an error while loading model file ${Ge}`),Ye}const we=be.model==="legacy"?1536:512,et=we/16,ge=new N.FrameProcessor(Te.process,Te.reset_state,{positiveSpeechThreshold:be.positiveSpeechThreshold,negativeSpeechThreshold:be.negativeSpeechThreshold,redemptionMs:be.redemptionMs,preSpeechPadMs:be.preSpeechPadMs,minSpeechMs:be.minSpeechMs,submitUserSpeechOnPause:be.submitUserSpeechOnPause},et),Re=new ye(be,ge,Te,we);if(be.startOnLoad)try{await Re.start()}catch(Ye){throw console.error("Error starting micVad",Ye),Ye}return Re}}d.MicVAD=ye})(Hi)),Hi}var $h;function iy(){return $h||($h=1,(function(d){Object.defineProperty(d,"__esModule",{value:!0}),d.getDefaultRealTimeVADOptions=d.MicVAD=d.DEFAULT_MODEL=d.utils=d.NonRealTimeVAD=d.Message=d.FrameProcessor=d.defaultModelFetcher=d.baseAssetPath=void 0;var h=Fh();Object.defineProperty(d,"baseAssetPath",{enumerable:!0,get:function(){return h.baseAssetPath}});var S=Jo();Object.defineProperty(d,"defaultModelFetcher",{enumerable:!0,get:function(){return S.defaultModelFetcher}});var O=eu();Object.defineProperty(d,"FrameProcessor",{enumerable:!0,get:function(){return O.FrameProcessor}});var E=gs();Object.defineProperty(d,"Message",{enumerable:!0,get:function(){return E.Message}});var U=Jg();Object.defineProperty(d,"NonRealTimeVAD",{enumerable:!0,get:function(){return U.NonRealTimeVAD}});const N=ey();d.utils={audioFileToArray:N.audioFileToArray,minFramesForTargetMS:N.minFramesForTargetMS,arrayBufferToBase64:N.arrayBufferToBase64,encodeWAV:N.encodeWAV};var z=ry();Object.defineProperty(d,"DEFAULT_MODEL",{enumerable:!0,get:function(){return z.DEFAULT_MODEL}}),Object.defineProperty(d,"MicVAD",{enumerable:!0,get:function(){return z.MicVAD}}),Object.defineProperty(d,"getDefaultRealTimeVADOptions",{enumerable:!0,get:function(){return z.getDefaultRealTimeVADOptions}})})(Io)),Io}var Zh=iy();const ay=Hg(Zh),Dy=Kg({__proto__:null,default:ay},[Zh]);/*!
 * ONNX Runtime Web v1.31.1
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License.
 */var tu=Object.defineProperty,ny=Object.getOwnPropertyDescriptor,sy=Object.getOwnPropertyNames,oy=Object.prototype.hasOwnProperty,uy=(d=>typeof require<"u"?require:typeof Proxy<"u"?new Proxy(d,{get:(h,S)=>(typeof require<"u"?require:h)[S]}):d)(function(d){if(typeof require<"u")return require.apply(this,arguments);throw Error('Dynamic require of "'+d+'" is not supported')}),nt=(d,h,S)=>()=>{if(S)throw S[0];try{return d&&(h=d(d=0)),h}catch(O){throw S=[O],O}},ys=(d,h)=>{for(var S in h)tu(d,S,{get:h[S],enumerable:!0})},ly=(d,h,S,O)=>{if(h&&typeof h=="object"||typeof h=="function")for(let E of sy(h))!oy.call(d,E)&&E!==S&&tu(d,E,{get:()=>h[E],enumerable:!(O=ny(h,E))||O.enumerable});return d},Zo=d=>ly(tu({},"__esModule",{value:!0}),d),dn,Ki,zo,Wn,Ro,Xh,Qh,ru=nt(()=>{"use strict";dn=new Map,Ki=[],zo=new WeakMap,Wn=(d,h,S)=>{if(h&&typeof h.init=="function"&&typeof h.createInferenceSessionHandler=="function"){let O=dn.get(d);if(O===void 0)dn.set(d,{backend:h,priority:S});else{if(O.priority>S)return;if(O.priority===S&&O.backend!==h)throw new Error(`cannot register backend "${d}" using priority ${S}`)}if(S>=0){let E=Ki.indexOf(d);E!==-1&&Ki.splice(E,1);for(let U=0;U<Ki.length;U++)if(dn.get(Ki[U]).priority<=S){Ki.splice(U,0,d);return}Ki.push(d)}return}throw new TypeError("not a valid backend")},Ro=async d=>{let h=dn.get(d);if(!h)return"backend not found.";if(h.initialized)return h.backend;if(h.aborted)return h.error;{let S=!!h.initPromise;try{if(!S){let O=h.backend,E=zo.get(O);h.initPromise=E?E.then(async()=>O.init(d),async()=>O.init(d)):O.init(d),zo.set(O,h.initPromise)}return await h.initPromise,h.initialized=!0,h.backend}catch(O){return S||(h.error=`${O}`,h.aborted=!0),h.error}finally{delete h.initPromise}}},Xh=async d=>{let h=d.executionProviders||[],S=h.map(x=>typeof x=="string"?x:x.name),O=S.length===0?Ki:S,E,U=[],N=new Set;for(let x of O){let q=await Ro(x);typeof q=="string"?U.push({name:x,err:q}):(E||(E=q),E===q&&N.add(x))}if(!E)throw new Error(`no available backend found. ERR: ${U.map(x=>`[${x.name}] ${x.err}`).join(", ")}`);for(let{name:x,err:q}of U)S.includes(x)&&console.warn(`removing requested execution provider "${x}" from session options because it is not available: ${q}`);let z=h.filter(x=>N.has(typeof x=="string"?x:x.name));return[E,new Proxy(d,{get:(x,q)=>q==="executionProviders"?z:Reflect.get(x,q)})]},Qh=async()=>{let d=[];for(let S of Ki){if(typeof dn.get(S).backend.createLoraAdapterHandler!="function")continue;let O=await Ro(S);if(typeof O!="string")return O;d.push({name:S,err:O})}let h=d.length===0?"":` ERR: ${d.map(S=>`[${S.name}] ${S.err}`).join(", ")}`;throw new Error(`no available backend supports LoRA adapters.${h}`)}}),dy=nt(()=>{"use strict";ru()}),Yh,py=nt(()=>{"use strict";Yh="1.31.1"}),Bo,ar,Jh=nt(()=>{"use strict";py(),Bo="warning",ar={wasm:{},webgl:{},webgpu:{},versions:{common:Yh},set logLevel(d){if(d!==void 0){if(typeof d!="string"||["verbose","info","warning","error","fatal"].indexOf(d)===-1)throw new Error(`Unsupported logging level: ${d}`);Bo=d}},get logLevel(){return Bo}},Object.defineProperty(ar,"logLevel",{enumerable:!0})}),Pt,cy=nt(()=>{"use strict";Jh(),Pt=ar}),fs,Mo,Zi,Xi,nn,sn,iu=nt(()=>{"use strict";Jh(),fs=(d,h)=>{(typeof ar.trace>"u"?!ar.wasm.trace:!ar.trace)||console.timeStamp(`${d}::ORT::${h}`)},Mo=(d,h)=>{var E;let S=((E=new Error().stack)==null?void 0:E.split(/\r\n|\r|\n/g))||[],O=!1;for(let U=0;U<S.length;U++){if(O&&!S[U].includes("TRACE_FUNC")){let N=`FUNC_${d}::${S[U].trim().split(" ")[1]}`;h&&(N+=`::${h}`),fs("CPU",N);return}S[U].includes("TRACE_FUNC")&&(O=!0)}},Zi=d=>{(typeof ar.trace>"u"?!ar.wasm.trace:!ar.trace)||Mo("BEGIN",d)},Xi=d=>{(typeof ar.trace>"u"?!ar.wasm.trace:!ar.trace)||Mo("END",d)},nn=d=>{(typeof ar.trace>"u"?!ar.wasm.trace:!ar.trace)||console.time(`ORT::${d}`)},sn=d=>{(typeof ar.trace>"u"?!ar.wasm.trace:!ar.trace)||console.timeEnd(`ORT::${d}`)}}),au,em=nt(()=>{"use strict";ru(),iu(),au=class tm{constructor(h,S){this.backend=h,this.handler=S}static async create(h){if(Zi(),typeof h!="string"&&!(h instanceof Uint8Array))throw new TypeError("Unexpected argument[0]: must be 'path' or 'buffer'.");let S=await Qh(),O=await S.createLoraAdapterHandler(h);return Xi(),new tm(S,O)}async release(){return this.handler.dispose()}}}),rm,im,fy=nt(()=>{"use strict";rm=(d,h)=>{let S=typeof document<"u"?document.createElement("canvas"):new OffscreenCanvas(1,1);S.width=d.dims[3],S.height=d.dims[2];let O=S.getContext("2d");if(O!=null){let E,U;(h==null?void 0:h.tensorLayout)!==void 0&&h.tensorLayout==="NHWC"?(E=d.dims[2],U=d.dims[3]):(E=d.dims[3],U=d.dims[2]);let N=(h==null?void 0:h.format)!==void 0?h.format:"RGB",z=h==null?void 0:h.norm,x,q;z===void 0||z.mean===void 0?x=[255,255,255,255]:typeof z.mean=="number"?x=[z.mean,z.mean,z.mean,z.mean]:(x=[z.mean[0],z.mean[1],z.mean[2],0],z.mean[3]!==void 0&&(x[3]=z.mean[3])),z===void 0||z.bias===void 0?q=[0,0,0,0]:typeof z.bias=="number"?q=[z.bias,z.bias,z.bias,z.bias]:(q=[z.bias[0],z.bias[1],z.bias[2],0],z.bias[3]!==void 0&&(q[3]=z.bias[3]));let W=U*E,ee=0,Q=W,Y=W*2,ae=-1;N==="RGBA"?(ee=0,Q=W,Y=W*2,ae=W*3):N==="RGB"?(ee=0,Q=W,Y=W*2):N==="RBG"&&(ee=0,Y=W,Q=W*2);for(let ue=0;ue<U;ue++)for(let xe=0;xe<E;xe++){let ye=(d.data[ee++]-q[0])*x[0],le=(d.data[Q++]-q[1])*x[1],ce=(d.data[Y++]-q[2])*x[2],be=ae===-1?255:(d.data[ae++]-q[3])*x[3];O.fillStyle="rgba("+ye+","+le+","+ce+","+be+")",O.fillRect(xe,ue,1,1)}if("toDataURL"in S)return S.toDataURL();throw new Error("toDataURL is not supported")}else throw new Error("Can not access image data")},im=(d,h)=>{let S=typeof document<"u"?document.createElement("canvas").getContext("2d"):new OffscreenCanvas(1,1).getContext("2d"),O;if(S!=null){let E,U,N;(h==null?void 0:h.tensorLayout)!==void 0&&h.tensorLayout==="NHWC"?(E=d.dims[2],U=d.dims[1],N=d.dims[3]):(E=d.dims[3],U=d.dims[2],N=d.dims[1]);let z=h!==void 0&&h.format!==void 0?h.format:"RGB",x=h==null?void 0:h.norm,q,W;x===void 0||x.mean===void 0?q=[255,255,255,255]:typeof x.mean=="number"?q=[x.mean,x.mean,x.mean,x.mean]:(q=[x.mean[0],x.mean[1],x.mean[2],255],x.mean[3]!==void 0&&(q[3]=x.mean[3])),x===void 0||x.bias===void 0?W=[0,0,0,0]:typeof x.bias=="number"?W=[x.bias,x.bias,x.bias,x.bias]:(W=[x.bias[0],x.bias[1],x.bias[2],0],x.bias[3]!==void 0&&(W[3]=x.bias[3]));let ee=U*E;if(h!==void 0&&(h.format!==void 0&&N===4&&h.format!=="RGBA"||N===3&&h.format!=="RGB"&&h.format!=="BGR"))throw new Error("Tensor format doesn't match input tensor dims");let Q=4,Y=0,ae=1,ue=2,xe=3,ye=0,le=ee,ce=ee*2,be=-1;z==="RGBA"?(ye=0,le=ee,ce=ee*2,be=ee*3):z==="RGB"?(ye=0,le=ee,ce=ee*2):z==="RBG"&&(ye=0,ce=ee,le=ee*2),O=S.createImageData(E,U);for(let Ge=0;Ge<U*E;Y+=Q,ae+=Q,ue+=Q,xe+=Q,Ge++)O.data[Y]=(d.data[ye++]-W[0])*q[0],O.data[ae]=(d.data[le++]-W[1])*q[1],O.data[ue]=(d.data[ce++]-W[2])*q[2],O.data[xe]=be===-1?255:(d.data[be++]-W[3])*q[3]}else throw new Error("Can not access image data");return O}}),ss,am,nm,sm,om,um,hy=nt(()=>{"use strict";nu(),ss=(d,h)=>{if(d===void 0)throw new Error("Image buffer must be defined");if(h.height===void 0||h.width===void 0)throw new Error("Image height and width must be defined");if(h.tensorLayout==="NHWC")throw new Error("NHWC Tensor layout is not supported yet");let{height:S,width:O}=h,E=h.norm??{mean:255,bias:0},U,N;typeof E.mean=="number"?U=[E.mean,E.mean,E.mean,E.mean]:U=[E.mean[0],E.mean[1],E.mean[2],E.mean[3]??255],typeof E.bias=="number"?N=[E.bias,E.bias,E.bias,E.bias]:N=[E.bias[0],E.bias[1],E.bias[2],E.bias[3]??0];let z=h.format!==void 0?h.format:"RGBA",x=h.tensorFormat!==void 0&&h.tensorFormat!==void 0?h.tensorFormat:"RGB",q=S*O,W=x==="RGBA"?new Float32Array(q*4):new Float32Array(q*3),ee=4,Q=0,Y=1,ae=2,ue=3,xe=0,ye=q,le=q*2,ce=-1;z==="RGB"&&(ee=3,Q=0,Y=1,ae=2,ue=-1),x==="RGBA"?ce=q*3:x==="RBG"?(xe=0,le=q,ye=q*2):x==="BGR"&&(le=0,ye=q,xe=q*2);for(let be=0;be<q;be++,Q+=ee,ae+=ee,Y+=ee,ue+=ee)W[xe++]=(d[Q]+N[0])/U[0],W[ye++]=(d[Y]+N[1])/U[1],W[le++]=(d[ae]+N[2])/U[2],ce!==-1&&ue!==-1&&(W[ce++]=(d[ue]+N[3])/U[3]);return x==="RGBA"?new Mr("float32",W,[1,4,S,O]):new Mr("float32",W,[1,3,S,O])},am=async(d,h)=>{let S=typeof HTMLImageElement<"u"&&d instanceof HTMLImageElement,O=typeof ImageData<"u"&&d instanceof ImageData,E=typeof ImageBitmap<"u"&&d instanceof ImageBitmap,U=typeof d=="string",N,z=h??{},x=()=>{if(typeof document<"u")return document.createElement("canvas");if(typeof OffscreenCanvas<"u")return new OffscreenCanvas(1,1);throw new Error("Canvas is not supported")},q=W=>typeof HTMLCanvasElement<"u"&&W instanceof HTMLCanvasElement||W instanceof OffscreenCanvas?W.getContext("2d"):null;if(S){let W=x();W.width=d.width,W.height=d.height;let ee=q(W);if(ee!=null){let Q=d.height,Y=d.width;if(h!==void 0&&h.resizedHeight!==void 0&&h.resizedWidth!==void 0&&(Q=h.resizedHeight,Y=h.resizedWidth),h!==void 0){if(z=h,h.tensorFormat!==void 0)throw new Error("Image input config format must be RGBA for HTMLImageElement");z.tensorFormat="RGBA",z.height=Q,z.width=Y}else z.tensorFormat="RGBA",z.height=Q,z.width=Y;ee.drawImage(d,0,0),N=ee.getImageData(0,0,Y,Q).data}else throw new Error("Can not access image data")}else if(O){let W,ee;if(h!==void 0&&h.resizedWidth!==void 0&&h.resizedHeight!==void 0?(W=h.resizedHeight,ee=h.resizedWidth):(W=d.height,ee=d.width),h!==void 0&&(z=h),z.format="RGBA",z.height=W,z.width=ee,h!==void 0){let Q=x();Q.width=ee,Q.height=W;let Y=q(Q);if(Y!=null)Y.putImageData(d,0,0),N=Y.getImageData(0,0,ee,W).data;else throw new Error("Can not access image data")}else N=d.data}else if(E){if(h===void 0)throw new Error("Please provide image config with format for Imagebitmap");let W=x();W.width=d.width,W.height=d.height;let ee=q(W);if(ee!=null){let Q=d.height,Y=d.width;return ee.drawImage(d,0,0,Y,Q),N=ee.getImageData(0,0,Y,Q).data,z.height=Q,z.width=Y,ss(N,z)}else throw new Error("Can not access image data")}else{if(U)return new Promise((W,ee)=>{let Q=x(),Y=q(Q);if(!d||!Y)return ee();let ae=new Image;ae.crossOrigin="Anonymous",ae.src=d,ae.onload=()=>{Q.width=ae.width,Q.height=ae.height,Y.drawImage(ae,0,0,Q.width,Q.height);let ue=Y.getImageData(0,0,Q.width,Q.height);z.height=Q.height,z.width=Q.width,W(ss(ue.data,z))}});throw new Error("Input data provided is not supported - aborted tensor creation")}if(N!==void 0)return ss(N,z);throw new Error("Input data provided is not supported - aborted tensor creation")},nm=(d,h)=>{let{width:S,height:O,download:E,dispose:U}=h,N=[1,O,S,4];return new Mr({location:"texture",type:"float32",texture:d,dims:N,download:E,dispose:U})},sm=(d,h)=>{let{dataType:S,dims:O,download:E,dispose:U}=h;return new Mr({location:"gpu-buffer",type:S??"float32",gpuBuffer:d,dims:O,download:E,dispose:U})},om=(d,h)=>{let{dataType:S,dims:O,download:E,dispose:U}=h;return new Mr({location:"ml-tensor",type:S??"float32",mlTensor:d,dims:O,download:E,dispose:U})},um=(d,h,S)=>new Mr({location:"cpu-pinned",type:d,data:h,dims:S??[h.length]})}),an,Gn,Do,lm,my=nt(()=>{"use strict";an=new Map([["float32",Float32Array],["uint8",Uint8Array],["int8",Int8Array],["uint16",Uint16Array],["int16",Int16Array],["int32",Int32Array],["bool",Uint8Array],["float64",Float64Array],["uint32",Uint32Array],["int4",Uint8Array],["uint4",Uint8Array]]),Gn=new Map([[Float32Array,"float32"],[Uint8Array,"uint8"],[Int8Array,"int8"],[Uint16Array,"uint16"],[Int16Array,"int16"],[Int32Array,"int32"],[Float64Array,"float64"],[Uint32Array,"uint32"]]),Do=!1,lm=()=>{if(!Do){Do=!0;let d=typeof BigInt64Array<"u"&&BigInt64Array.from,h=typeof BigUint64Array<"u"&&BigUint64Array.from,S=globalThis.Float16Array,O=typeof S<"u"&&S.from;d&&(an.set("int64",BigInt64Array),Gn.set(BigInt64Array,"int64")),h&&(an.set("uint64",BigUint64Array),Gn.set(BigUint64Array,"uint64")),O?(an.set("float16",S),Gn.set(S,"float16")):an.set("float16",Uint16Array)}}}),dm,pm,gy=nt(()=>{"use strict";nu(),dm=d=>{let h=1;for(let S=0;S<d.length;S++){let O=d[S];if(typeof O!="number"||!Number.isSafeInteger(O))throw new TypeError(`dims[${S}] must be an integer, got: ${O}`);if(O<0)throw new RangeError(`dims[${S}] must be a non-negative integer, got: ${O}`);h*=O}return h},pm=(d,h)=>{switch(d.location){case"cpu":return new Mr(d.type,d.data,h);case"cpu-pinned":return new Mr({location:"cpu-pinned",data:d.data,type:d.type,dims:h});case"texture":return new Mr({location:"texture",texture:d.texture,type:d.type,dims:h});case"gpu-buffer":return new Mr({location:"gpu-buffer",gpuBuffer:d.gpuBuffer,type:d.type,dims:h});case"ml-tensor":return new Mr({location:"ml-tensor",mlTensor:d.mlTensor,type:d.type,dims:h});default:throw new Error(`tensorReshape: tensor location ${d.location} is not supported`)}}}),Mr,nu=nt(()=>{"use strict";fy(),hy(),my(),gy(),Mr=class{constructor(d,h,S){lm();let O,E;if(typeof d=="object"&&"location"in d)switch(this.dataLocation=d.location,O=d.type,E=d.dims,d.location){case"cpu-pinned":{let N=an.get(O);if(!N)throw new TypeError(`unsupported type "${O}" to create tensor from pinned buffer`);if(!(d.data instanceof N))throw new TypeError(`buffer should be of type ${N.name}`);this.cpuData=d.data;break}case"texture":{if(O!=="float32")throw new TypeError(`unsupported type "${O}" to create tensor from texture`);this.gpuTextureData=d.texture,this.downloader=d.download,this.disposer=d.dispose;break}case"gpu-buffer":{if(O!=="float32"&&O!=="float16"&&O!=="int32"&&O!=="int64"&&O!=="uint32"&&O!=="uint8"&&O!=="bool"&&O!=="uint4"&&O!=="int4")throw new TypeError(`unsupported type "${O}" to create tensor from gpu buffer`);this.gpuBufferData=d.gpuBuffer,this.downloader=d.download,this.disposer=d.dispose;break}case"ml-tensor":{if(O!=="float32"&&O!=="float16"&&O!=="int32"&&O!=="int64"&&O!=="uint32"&&O!=="uint64"&&O!=="int8"&&O!=="uint8"&&O!=="bool"&&O!=="uint4"&&O!=="int4")throw new TypeError(`unsupported type "${O}" to create tensor from MLTensor`);this.mlTensorData=d.mlTensor,this.downloader=d.download,this.disposer=d.dispose;break}default:throw new Error(`Tensor constructor: unsupported location '${this.dataLocation}'`)}else{let N,z;if(typeof d=="string")if(O=d,z=S,d==="string"){if(!Array.isArray(h))throw new TypeError("A string tensor's data must be a string array.");N=h}else{let x=an.get(d);if(x===void 0)throw new TypeError(`Unsupported tensor type: ${d}.`);if(Array.isArray(h)){if(d==="float16"&&x===Uint16Array||d==="uint4"||d==="int4")throw new TypeError(`Creating a ${d} tensor from number array is not supported. Please use ${x.name} as data.`);d==="uint64"||d==="int64"?N=x.from(h,BigInt):N=x.from(h)}else if(h instanceof x)N=h;else if(h instanceof Uint8ClampedArray)if(d==="uint8")N=Uint8Array.from(h);else throw new TypeError("A Uint8ClampedArray tensor's data must be type of uint8");else if(d==="float16"&&h instanceof Uint16Array&&x!==Uint16Array)N=new globalThis.Float16Array(h.buffer,h.byteOffset,h.length);else throw new TypeError(`A ${O} tensor's data must be type of ${x}`)}else if(z=h,Array.isArray(d)){if(d.length===0)throw new TypeError("Tensor type cannot be inferred from an empty array.");let x=typeof d[0];if(x==="string")O="string",N=d;else if(x==="boolean")O="bool",N=Uint8Array.from(d);else throw new TypeError(`Invalid element type of data array: ${x}.`)}else if(d instanceof Uint8ClampedArray)O="uint8",N=Uint8Array.from(d);else{let x=Gn.get(d.constructor);if(x===void 0)throw new TypeError(`Unsupported type for tensor data: ${d.constructor}.`);O=x,N=d}if(z===void 0)z=[N.length];else if(!Array.isArray(z))throw new TypeError("A tensor's dims must be a number array");E=z,this.cpuData=N,this.dataLocation="cpu"}let U=dm(E);if(this.cpuData&&U!==this.cpuData.length&&!((O==="uint4"||O==="int4")&&Math.ceil(U/2)===this.cpuData.length))throw new Error(`Tensor's size(${U}) does not match data length(${this.cpuData.length}).`);this.type=O,this.dims=E,this.size=U}static async fromImage(d,h){return am(d,h)}static fromTexture(d,h){return nm(d,h)}static fromGpuBuffer(d,h){return sm(d,h)}static fromMLTensor(d,h){return om(d,h)}static fromPinnedBuffer(d,h,S){return um(d,h,S)}toDataURL(d){return rm(this,d)}toImageData(d){return im(this,d)}get data(){if(this.ensureValid(),!this.cpuData)throw new Error("The data is not on CPU. Use `getData()` to download GPU data to CPU, or use `texture` or `gpuBuffer` property to access the GPU data directly.");return this.cpuData}get location(){return this.dataLocation}get texture(){if(this.ensureValid(),!this.gpuTextureData)throw new Error("The data is not stored as a WebGL texture.");return this.gpuTextureData}get gpuBuffer(){if(this.ensureValid(),!this.gpuBufferData)throw new Error("The data is not stored as a WebGPU buffer.");return this.gpuBufferData}get mlTensor(){if(this.ensureValid(),!this.mlTensorData)throw new Error("The data is not stored as a WebNN MLTensor.");return this.mlTensorData}async getData(d){switch(this.ensureValid(),this.dataLocation){case"cpu":case"cpu-pinned":return this.data;case"texture":case"gpu-buffer":case"ml-tensor":{if(!this.downloader)throw new Error("The current tensor is not created with a specified data downloader.");if(this.isDownloading)throw new Error("The current tensor is being downloaded.");try{this.isDownloading=!0;let h=await this.downloader();return this.downloader=void 0,this.dataLocation="cpu",this.cpuData=h,d&&this.disposer&&(this.disposer(),this.disposer=void 0),h}finally{this.isDownloading=!1}}default:throw new Error(`cannot get data from location: ${this.dataLocation}`)}}dispose(){if(this.isDownloading)throw new Error("The current tensor is being downloaded.");this.disposer&&(this.disposer(),this.disposer=void 0),this.cpuData=void 0,this.gpuTextureData=void 0,this.gpuBufferData=void 0,this.mlTensorData=void 0,this.downloader=void 0,this.isDownloading=void 0,this.dataLocation="none"}ensureValid(){if(this.dataLocation==="none")throw new Error("The tensor is disposed.")}reshape(d){if(this.ensureValid(),this.downloader||this.disposer)throw new Error("Cannot reshape a tensor that owns GPU resource.");return pm(this,d)}}}),ti,cm=nt(()=>{"use strict";nu(),ti=Mr}),fm,yy=nt(()=>{"use strict";ru(),em(),cm(),iu(),fm=class hm{constructor(h,S){this.handler=h,this.backend=S}async run(h,S,O){Zi(),nn("InferenceSession.run");let E={},U={};if(typeof h!="object"||h===null||h instanceof ti||Array.isArray(h))throw new TypeError("'feeds' must be an object that use input names as keys and OnnxValue as corresponding values.");let N=!0;if(typeof S=="object"){if(S===null)throw new TypeError("Unexpected argument[1]: cannot be null.");if(S instanceof ti)throw new TypeError("'fetches' cannot be a Tensor");if(Array.isArray(S)){if(S.length===0)throw new TypeError("'fetches' cannot be an empty array.");N=!1;for(let W of S){if(typeof W!="string")throw new TypeError("'fetches' must be a string array or an object.");if(this.outputNames.indexOf(W)===-1)throw new RangeError(`'fetches' contains invalid output name: ${W}.`);E[W]=null}if(typeof O=="object"&&O!==null)U=O;else if(typeof O<"u")throw new TypeError("'options' must be an object.")}else{let W=!1,ee=Object.getOwnPropertyNames(S);for(let Q of this.outputNames)if(ee.indexOf(Q)!==-1){let Y=S[Q];(Y===null||Y instanceof ti)&&(W=!0,N=!1,E[Q]=Y)}if(W){if(typeof O=="object"&&O!==null)U=O;else if(typeof O<"u")throw new TypeError("'options' must be an object.")}else U=S}}else if(typeof S<"u")throw new TypeError("Unexpected argument[1]: must be 'fetches' or 'options'.");for(let W of this.inputNames)if(typeof h[W]>"u")throw new Error(`input '${W}' is missing in 'feeds'.`);if(N)for(let W of this.outputNames)E[W]=null;let z;if(U.activeLoraAdapters!==void 0){if(!Array.isArray(U.activeLoraAdapters))throw new TypeError("'activeLoraAdapters' must be an array.");z=U.activeLoraAdapters.map(W=>{if(!(W instanceof au))throw new TypeError("'activeLoraAdapters' must be an array of LoraAdapter objects.");if(W.backend!==this.backend)throw new Error("LoRA adapter was created by a different backend than the session.");return W.handler})}let x=await this.handler.run(h,E,U,z),q={};for(let W in x)if(Object.hasOwnProperty.call(x,W)){let ee=x[W];ee instanceof ti?q[W]=ee:q[W]=new ti(ee.type,ee.data,ee.dims)}return sn("InferenceSession.run"),Xi(),q}async release(){return this.handler.dispose()}static async create(h,S,O,E){Zi(),nn("InferenceSession.create");let U,N={};if(typeof h=="string"){if(U=h,typeof S=="object"&&S!==null)N=S;else if(typeof S<"u")throw new TypeError("'options' must be an object.")}else if(h instanceof Uint8Array){if(U=h,typeof S=="object"&&S!==null)N=S;else if(typeof S<"u")throw new TypeError("'options' must be an object.")}else if(h instanceof ArrayBuffer||typeof SharedArrayBuffer<"u"&&h instanceof SharedArrayBuffer){let W=h,ee=0,Q=h.byteLength;if(typeof S=="object"&&S!==null)N=S;else if(typeof S=="number"){if(ee=S,!Number.isSafeInteger(ee))throw new RangeError("'byteOffset' must be an integer.");if(ee<0||ee>=W.byteLength)throw new RangeError(`'byteOffset' is out of range [0, ${W.byteLength}).`);if(Q=h.byteLength-ee,typeof O=="number"){if(Q=O,!Number.isSafeInteger(Q))throw new RangeError("'byteLength' must be an integer.");if(Q<=0||ee+Q>W.byteLength)throw new RangeError(`'byteLength' is out of range (0, ${W.byteLength-ee}].`);if(typeof E=="object"&&E!==null)N=E;else if(typeof E<"u")throw new TypeError("'options' must be an object.")}else if(typeof O<"u")throw new TypeError("'byteLength' must be a number.")}else if(typeof S<"u")throw new TypeError("'options' must be an object.");U=new Uint8Array(W,ee,Q)}else throw new TypeError("Unexpected argument[0]: must be 'path' or 'buffer'.");let[z,x]=await Xh(N),q=await z.createInferenceSessionHandler(U,x);return sn("InferenceSession.create"),Xi(),new hm(q,z)}startProfiling(){this.handler.startProfiling()}endProfiling(){this.handler.endProfiling()}get inputNames(){return this.handler.inputNames}get outputNames(){return this.handler.outputNames}get inputMetadata(){return this.handler.inputMetadata}get outputMetadata(){return this.handler.outputMetadata}}}),su,wy=nt(()=>{"use strict";yy(),su=fm}),ou,by=nt(()=>{"use strict";em(),ou=au}),_y=nt(()=>{"use strict"}),vy=nt(()=>{"use strict"}),$y=nt(()=>{"use strict"}),xy=nt(()=>{"use strict"}),mm={};ys(mm,{InferenceSession:()=>su,LoraAdapter:()=>ou,TRACE:()=>fs,TRACE_EVENT_BEGIN:()=>nn,TRACE_EVENT_END:()=>sn,TRACE_FUNC_BEGIN:()=>Zi,TRACE_FUNC_END:()=>Xi,Tensor:()=>ti,env:()=>Pt,registerBackend:()=>Wn});var xa=nt(()=>{"use strict";dy(),cy(),wy(),by(),cm(),_y(),vy(),iu(),$y(),xy()}),uu=nt(()=>{"use strict"}),gm={};ys(gm,{default:()=>ym});var Po,Uo,ym,Ty=nt(()=>{"use strict";var d;Om(),hn(),lu(),Po="ort-wasm-proxy-worker",Uo=((d=globalThis.self)==null?void 0:d.name)===Po,Uo&&(self.onmessage=h=>{let{type:S,in:O}=h.data;try{switch(S){case"init-wasm":du(O.wasm).then(()=>{mu(O).then(()=>{postMessage({type:S})},E=>{postMessage({type:S,err:E})})},E=>{postMessage({type:S,err:E})});break;case"init-ep":{let{epName:E,env:U}=O;gu(U,E).then(()=>{postMessage({type:S})},N=>{postMessage({type:S,err:N})});break}case"copy-from":{let{buffer:E}=O,U=ms(E);postMessage({type:S,out:U});break}case"create":{let{model:E,options:U}=O;yu(E,U).then(N=>{postMessage({type:S,out:N})},N=>{postMessage({type:S,err:N})});break}case"release":wu(O),postMessage({type:S});break;case"run":{let{sessionId:E,inputIndices:U,inputs:N,outputIndices:z,options:x}=O;bu(E,U,N,z,new Array(z.length).fill(null),x).then(q=>{q.some(W=>W[3]!=="cpu")?postMessage({type:S,err:"Proxy does not support non-cpu tensor location."}):postMessage({type:S,out:q},vu([...N,...q]))},q=>{postMessage({type:S,err:q})});break}case"end-profiling":_u(O),postMessage({type:S});break;default:}}catch(E){postMessage({type:S,err:E})}}),ym=Uo?null:h=>new Worker(h??Br,{type:"module",name:Po})}),wm={};ys(wm,{default:()=>bm});async function xh(d={}){var qt,ga;var h=d,S=!!globalThis.window,O=!!globalThis.WorkerGlobalScope,E=O&&((qt=self.name)==null?void 0:qt.startsWith("em-pthread"));h.mountExternalData=(p,_)=>{p.startsWith("./")&&(p=p.substring(2)),(h.$b||(h.$b=new Map)).set(p,_)},h.unmountExternalData=()=>{delete h.$b,delete h.uc,delete h.tc,delete h.vc},globalThis.SharedArrayBuffer??new WebAssembly.Memory({initial:0,maximum:0,shared:!0}).buffer.constructor;var U,N,z=(p,_)=>{throw _},x=import.meta.url,q="";if(S||O){try{q=new URL(".",x).href}catch{}O&&(N=p=>{var _=new XMLHttpRequest;return _.open("GET",p,!1),_.responseType="arraybuffer",_.send(null),new Uint8Array(_.response)}),U=async p=>{if(Ge(p))return new Promise((B,C)=>{var L=new XMLHttpRequest;L.open("GET",p,!0),L.responseType="arraybuffer",L.onload=()=>{L.status==200||L.status==0&&L.response?B(L.response):C(L.status)},L.onerror=C,L.send(null)});var _=await fetch(p,{credentials:"same-origin"});if(_.ok)return _.arrayBuffer();throw Error(_.status+" : "+_.url)}}var W,ee,Q,Y,ae,ue,xe=console.log.bind(console),ye=console.error.bind(console),le=xe,ce=ye,be=!1,Ge=p=>p.startsWith("file://");function re(){_r.buffer!=we.buffer&&yt()}if(E){let p=function(_){try{var B=_.data,C=B.Yb;if(C==="load"){let L=[];self.onmessage=G=>L.push(G),ue=()=>{postMessage({Yb:"loaded"});for(let G of L)p(G);self.onmessage=p};for(let G of B.ic)h[G]&&!h[G].proxy||(h[G]=(...oe)=>{postMessage({Yb:"callHandler",hc:G,args:oe})},G=="print"&&(le=h[G]),G=="printErr"&&(ce=h[G]));_r=B.nc,yt(),ee=B.oc,ri(),zt()}else if(C==="run"){(function(L){var G=(re(),Ye)[L+52>>>2>>>0];L=(re(),Ye)[L+56>>>2>>>0],gi(G,G-L),Ve(G)})(B.Xb),Er(B.Xb,0,0,1,0,0),wt(),Yt(B.Xb),Te||(Te=!0);try{Ti(B.lc,B.bc)}catch(L){if(L!="unwind")throw L}}else B.target!=="setimmediate"&&(C==="checkMailbox"?Te&&$t():C&&(ce(`worker: received unknown command ${C}`),ce(B)))}catch(L){throw Ba(),L}};var Te=!1;self.onunhandledrejection=_=>{throw _.reason||_},self.onmessage=p}var we,et,ge,Re,Ye,Xt,ut,tt,je,Ze=!1;function yt(){var p=_r.buffer;h.HEAP8=we=new Int8Array(p),ge=new Int16Array(p),h.HEAPU8=et=new Uint8Array(p),h.HEAP32=Re=new Int32Array(p),h.HEAPU32=Ye=new Uint32Array(p),Xt=new Float32Array(p),ut=new Float64Array(p),tt=new BigInt64Array(p),new BigUint64Array(p)}function lr(){Ze=!0,E?ue():He.Wa()}function Ne(p){throw ce(p="Aborted("+p+")"),be=!0,p=new WebAssembly.RuntimeError(p+". Build with -sASSERTIONS for more info."),ae==null||ae(p),p}function Kt(){return{a:{V:bi,f:mn,v:gn,e:Si,k:Ta,g:ki,L:Ii,b:Ea,G:yn,ua:ta,j:bt,N:ra,La:si,qa:ia,sa:oi,Ma:aa,Ja:ui,Ca:na,Ia:li,$:di,ra:Ur,oa:vr,Ka:pi,pa:sa,Ra:Sa,Fa:ka,ma:jr,va:Ci,ja:Ia,X:wn,Ea:Yt,Oa:Aa,za:Ca,Aa:Oa,Ba:bn,xa:or,ya:ur,ka:ci,Ta:zi,Qa:Ce,M:Ri,Y:za,Pa:la,F:da,Na:pa,na:Lr,u:Oi,H:ca,T:Z,la:Tr,da:xr,Va:Ra,Ga:hi,Ha:Di,ta:sr,I:Pi,wa:pr,_:Vt,Da:Nr,Z:Kr,aa:Na,O:Zt,ba:cr,P:wr,w:ke,d:_t,m:Mt,n:Ot,q:K,ca:ht,E:yr,o:y,Q:rt,C:Fi,J:Ft,ea:st,W:_i,z:X,ga:Je,R:Be,ha:lt,y:pe,D:Ht,c:$e,r:f,i:Ua,Ua:Fa,l:$,p:k,s:A,t:j,x:ne,S:fe,A:ma,K:de,B:La,ia:F,U:te,fa:Pe,h:mi,a:_r,Sa:vt}}}async function ri(){function p(C,L){return He=C.exports,He=(function(){var G=He,oe=Ue=>()=>Ue()>>>0,Se=Ue=>Qe=>Ue(Qe)>>>0;return(G=Object.assign({},G)).Bb=oe(G.Bb),G.Db=Se(G.Db),G.Rb=Se(G.Rb),G.Sb=oe(G.Sb),G.Wb=Se(G.Wb),G})(),Qt.push(He.Eb),C=He,h._OrtInit=C.Xa,h._OrtGetLastError=C.Ya,h._OrtCreateSessionOptions=C.Za,h._OrtAppendExecutionProvider=C._a,h._OrtGetEpDevices=C.$a,h._OrtEpDevice_EpName=C.ab,h._OrtAppendExecutionProviderV2=C.bb,h._OrtAddFreeDimensionOverride=C.cb,h._OrtAddSessionConfigEntry=C.db,h._OrtReleaseSessionOptions=C.eb,h._OrtCreateSession=C.fb,h._OrtReleaseSession=C.gb,h._OrtGetInputOutputCount=C.hb,h._OrtGetInputOutputMetadata=C.ib,h._OrtFree=C.jb,h._OrtCreateTensor=C.kb,h._OrtGetTensorData=C.lb,h._OrtReleaseTensor=C.mb,h._OrtCreateLoraAdapter=C.nb,h._OrtReleaseLoraAdapter=C.ob,h._OrtCreateRunOptions=C.pb,h._OrtAddRunConfigEntry=C.qb,h._OrtRunOptionsAddActiveLoraAdapter=C.rb,h._OrtReleaseRunOptions=C.sb,h._OrtCreateBinding=C.tb,h._OrtBindInput=C.ub,h._OrtBindOutput=C.vb,h._OrtClearBoundOutputs=C.wb,h._OrtReleaseBinding=C.xb,h._OrtRunWithBinding=C.yb,h._OrtRun=C.zb,h._OrtEndProfiling=C.Ab,Fr=C.Bb,Zr=h._free=C.Cb,zr=h._malloc=C.Db,Er=C.Gb,Ba=C.Hb,Xr=C.Ib,fa=C.Jb,Ui=C.Kb,Ma=C.Lb,Li=C.Mb,qe=C.Nb,Rr=C.Ob,gi=C.Pb,Ve=C.Qb,yi=C.Rb,Fe=C.Sb,Ni=C.Tb,wi=C.Ub,ha=C.Vb,Da=C.Wb,Pa=C.Fb,ee=L,He}var _,B=Kt();return h.instantiateWasm?new Promise(C=>{h.instantiateWasm(B,(L,G)=>{C(p(L,G))})}):E?p(new WebAssembly.Instance(ee,Kt()),ee):(je??(je=h.locateFile?h.locateFile?h.locateFile("ort-wasm-simd-threaded.wasm",q):q+"ort-wasm-simd-threaded.wasm":new URL("/assets/ort-wasm-simd-threaded-qh98TCA_.wasm",import.meta.url).href),_=await(async function(C){var L=je;if(!W&&!Ge(L))try{var G=fetch(L,{credentials:"same-origin"});return await WebAssembly.instantiateStreaming(G,C)}catch(oe){ce(`wasm streaming compile failed: ${oe}`),ce("falling back to ArrayBuffer instantiation")}return(async function(oe,Se){try{var Ue=await(async function(Qe){if(!W)try{var mt=await U(Qe);return new Uint8Array(mt)}catch{}if(Qe==je&&W)Qe=new Uint8Array(W);else{if(!N)throw"both async and sync fetching of the wasm failed";Qe=N(Qe)}return Qe})(oe);return await WebAssembly.instantiate(Ue,Se)}catch(Qe){ce(`failed to asynchronously prepare wasm: ${Qe}`),Ne(Qe)}})(L,C)})(B),p(_.instance,_.module))}class dr{constructor(_){sh(this,"name","ExitStatus");this.message=`Program terminated with exit(${_})`,this.status=_}}var nr=p=>{p.terminate(),p.onmessage=()=>{}},Tt=[],Bt=0,fr=null,Cr=p=>{pt.length==0&&(St(),ii(pt[0]));var _=pt.pop();if(!_)return 6;ft.push(_),mr[p.Xb]=_,_.Xb=p.Xb;var B={Yb:"run",lc:p.kc,bc:p.bc,Xb:p.Xb};return _.postMessage(B,p.fc),0},hr=0,ct=(p,_,...B)=>{var C,L=16*B.length,G=Fe(),oe=yi(L),Se=oe>>>3;for(C of B)typeof C=="bigint"?((re(),tt)[Se++>>>0]=1n,(re(),tt)[Se++>>>0]=C):((re(),tt)[Se++>>>0]=0n,(re(),ut)[Se++>>>0]=C);return p=Xr(p,0,L,oe,_),Ve(G),p};function vt(p){if(E)return ct(0,1,p);if(Q=p,!(0<hr)){for(var _ of ft)nr(_);for(_ of pt)nr(_);pt=[],ft=[],mr={},be=!0}z(0,new dr(p))}function Ut(p){if(E)return ct(1,0,p);sr(p)}var sr=p=>{if(Q=p,E)throw Ut(p),"unwind";vt(p)},pt=[],ft=[],Qt=[],mr={},Qi=p=>{var _=p.Xb;delete mr[_],pt.push(p),ft.splice(ft.indexOf(p),1),p.Xb=0,fa(_)};function wt(){Qt.forEach(p=>p())}var ii=p=>new Promise(_=>{p.onmessage=L=>{var G=L.data;if(L=G.Yb,G.ac&&G.ac!=Fr()){var oe=mr[G.ac];oe?oe.postMessage(G,G.fc):ce(`Internal error! Worker sent a message "${L}" to target pthread ${G.ac}, but that thread no longer exists!`)}else L==="checkMailbox"?$t():L==="spawnThread"?Cr(G):L==="cleanupThread"?Wr(()=>{Qi(mr[G.mc])}):L==="loaded"?(p.loaded=!0,_(p)):G.target==="setimmediate"?p.postMessage(G):L==="uncaughtException"?p.onerror(G.error):L==="callHandler"?h[G.hc](...G.args):L&&ce(`worker sent an unknown command ${L}`)},p.onerror=L=>{throw ce(`worker sent an error! ${L.filename}:${L.lineno}: ${L.message}`),L};var B,C=[];for(B of[])h.propertyIsEnumerable(B)&&C.push(B);p.postMessage({Yb:"load",ic:C,nc:_r,oc:ee})});function St(){var p=new Worker((()=>{let _=URL;return import.meta.url>"file:"&&import.meta.url<"file;"?new _("ort.wasm.bundle.min.mjs",import.meta.url):new URL(import.meta.url)})(),{type:"module",workerData:"em-pthread",name:"em-pthread"});pt.push(p)}var _r,Yi=[],Xe=p=>{var _=Yi[p];return _||(Yi[p]=_=Pa.get(p)),_},Ti=(p,_)=>{hr=0,p=Xe(p)(_),0<hr?Q=p:Ui(p)},Ji=[],Dr=0;function mn(p){var _=new Ei(p>>>=0);return(re(),we)[_.Zb+12>>>0]==0&&(on(_,!0),Dr--),un(_,!1),Ji.push(_),Da(p)}var ai=0,gn=()=>{qe(0,0);var p=Ji.pop();Ni(p.cc),ai=0};function on(p,_){_=_?1:0,(re(),we)[p.Zb+12>>>0]=_}function un(p,_){_=_?1:0,(re(),we)[p.Zb+13>>>0]=_}class Ei{constructor(_){this.cc=_,this.Zb=_-24}}var kt=p=>{var _=ai;if(!_)return Rr(0),0;var B=new Ei(_);(re(),Ye)[B.Zb+16>>>2>>>0]=_;var C=(re(),Ye)[B.Zb+4>>>2>>>0];if(!C)return Rr(0),_;for(var L of p){if(L===0||L===C)break;if(ha(L,C,B.Zb+16))return Rr(L),_}return Rr(C),_};function Si(){return kt([])}function Ta(p){return kt([p>>>0])}function ki(p,_,B,C){return kt([p>>>0,_>>>0,B>>>0,C>>>0])}var Ii=()=>{var p=Ji.pop();p||Ne("no exception to throw");var _=p.cc;throw(re(),we)[p.Zb+13>>>0]==0&&(Ji.push(p),un(p,!0),on(p,!1),Dr++),wi(_),ai=_};function Ea(p,_,B){var C=new Ei(p>>>=0);throw _>>>=0,B>>>=0,(re(),Ye)[C.Zb+16>>>2>>>0]=0,(re(),Ye)[C.Zb+4>>>2>>>0]=_,(re(),Ye)[C.Zb+8>>>2>>>0]=B,wi(p),Dr++,ai=p}var yn=()=>Dr;function ea(p,_,B,C){return E?ct(2,1,p,_,B,C):ta(p,_,B,C)}function ta(p,_,B,C){if(p>>>=0,_>>>=0,B>>>=0,C>>>=0,!globalThis.SharedArrayBuffer)return 6;var L=[];return E&&L.length===0?ea(p,_,B,C):(p={kc:B,Xb:p,bc:C,fc:L},E?(p.Yb="spawnThread",postMessage(p,L),0):Cr(p))}function bt(p){throw ai||(ai=p>>>0),ai}var ni=globalThis.TextDecoder&&new TextDecoder,Pr=(p,_=0,B,C)=>{var L=_>>>=0;if(B=L+B,C)C=B;else{for(;p[L]&&!(L>=B);)++L;C=L}if(16<C-_&&p.buffer&&ni)return ni.decode(p.buffer instanceof ArrayBuffer?p.subarray(_,C):p.slice(_,C));for(L="";_<C;)if(128&(B=p[_++])){var G=63&p[_++];if((224&B)==192)L+=String.fromCharCode((31&B)<<6|G);else{var oe=63&p[_++];65536>(B=(240&B)==224?(15&B)<<12|G<<6|oe:(7&B)<<18|G<<12|oe<<6|63&p[_++])?L+=String.fromCharCode(B):(B-=65536,L+=String.fromCharCode(55296|B>>10,56320|1023&B))}}else L+=String.fromCharCode(B);return L},Ai=(p,_,B)=>(p>>>=0)?Pr((re(),et),p,_,B):"";function ra(p,_,B){return E?ct(3,1,p,_,B):0}function si(p,_){if(E)return ct(4,1,p,_)}function ia(p,_){if(E)return ct(5,1,p,_)}function oi(p,_,B){if(E)return ct(6,1,p,_,B)}function aa(p,_,B){return E?ct(7,1,p,_,B):0}function ui(p,_){if(E)return ct(8,1,p,_)}function na(p,_,B){if(E)return ct(9,1,p,_,B)}function li(p,_,B,C){if(E)return ct(10,1,p,_,B,C)}function di(p,_,B,C){if(E)return ct(11,1,p,_,B,C)}function Ur(p,_,B,C){if(E)return ct(12,1,p,_,B,C)}function vr(p){if(E)return ct(13,1,p)}function pi(p,_){if(E)return ct(14,1,p,_)}function sa(p,_,B){if(E)return ct(15,1,p,_,B)}var Sa=()=>Ne("");function ka(p){Er(p>>>0,!O,1,!S,131072,!1),wt()}var Wr=p=>{if(!be)try{if(p(),!(0<hr))try{E?Fr()&&Ui(Q):sr(Q)}catch(_){_ instanceof dr||_=="unwind"||z(0,_)}}catch(_){_ instanceof dr||_=="unwind"||z(0,_)}},Ae=!Atomics.waitAsync||((ga=globalThis.navigator)==null?void 0:ga.userAgent)&&91>Number((navigator.userAgent.match(/Chrom(e|ium)\/([0-9]+)\./)||[])[2]);function Yt(p){p>>>=0,Ae||(Atomics.waitAsync((re(),Re),p>>>2,p).value.then($t),p+=128,Atomics.store((re(),Re),p>>>2,1))}var $t=()=>Wr(()=>{var p=Fr();p&&(Yt(p),Li())});function jr(p,_){(p>>>=0)==_>>>0?setTimeout($t):E?postMessage({ac:p,Yb:"checkMailbox"}):(p=mr[p])&&p.postMessage({Yb:"checkMailbox"})}var _e=[];function Ci(p,_,B,C,L){for(_>>>=0,L>>>=0,_e.length=0,B=L>>>3,C=L+C>>>3;B<C;){var G;G=(re(),tt)[B++>>>0]?(re(),tt)[B++>>>0]:(re(),ut)[B++>>>0],_e.push(G)}return(_?Vr[_]:xt[p])(..._e)}var Ia=()=>{hr=0};function wn(p){p>>>=0,E?postMessage({Yb:"cleanupThread",mc:p}):Qi(mr[p])}function Aa(p){}function Ca(p,_){p=-9007199254740992>p||9007199254740992<p?NaN:Number(p),_>>>=0,p=new Date(1e3*p),(re(),Re)[_>>>2>>>0]=p.getUTCSeconds(),(re(),Re)[_+4>>>2>>>0]=p.getUTCMinutes(),(re(),Re)[_+8>>>2>>>0]=p.getUTCHours(),(re(),Re)[_+12>>>2>>>0]=p.getUTCDate(),(re(),Re)[_+16>>>2>>>0]=p.getUTCMonth(),(re(),Re)[_+20>>>2>>>0]=p.getUTCFullYear()-1900,(re(),Re)[_+24>>>2>>>0]=p.getUTCDay(),p=(p.getTime()-Date.UTC(p.getUTCFullYear(),0,1,0,0,0,0))/864e5|0,(re(),Re)[_+28>>>2>>>0]=p}var oa=p=>p%4==0&&(p%100!=0||p%400==0),Jt=[0,31,60,91,121,152,182,213,244,274,305,335],ua=[0,31,59,90,120,151,181,212,243,273,304,334];function Oa(p,_){p=-9007199254740992>p||9007199254740992<p?NaN:Number(p),_>>>=0,p=new Date(1e3*p),(re(),Re)[_>>>2>>>0]=p.getSeconds(),(re(),Re)[_+4>>>2>>>0]=p.getMinutes(),(re(),Re)[_+8>>>2>>>0]=p.getHours(),(re(),Re)[_+12>>>2>>>0]=p.getDate(),(re(),Re)[_+16>>>2>>>0]=p.getMonth(),(re(),Re)[_+20>>>2>>>0]=p.getFullYear()-1900,(re(),Re)[_+24>>>2>>>0]=p.getDay();var B=(oa(p.getFullYear())?Jt:ua)[p.getMonth()]+p.getDate()-1|0;(re(),Re)[_+28>>>2>>>0]=B,(re(),Re)[_+36>>>2>>>0]=-60*p.getTimezoneOffset(),B=new Date(p.getFullYear(),6,1).getTimezoneOffset();var C=new Date(p.getFullYear(),0,1).getTimezoneOffset();p=0|(B!=C&&p.getTimezoneOffset()==Math.min(C,B)),(re(),Re)[_+32>>>2>>>0]=p}function bn(p){p>>>=0;var _=new Date((re(),Re)[p+20>>>2>>>0]+1900,(re(),Re)[p+16>>>2>>>0],(re(),Re)[p+12>>>2>>>0],(re(),Re)[p+8>>>2>>>0],(re(),Re)[p+4>>>2>>>0],(re(),Re)[p>>>2>>>0],0),B=(re(),Re)[p+32>>>2>>>0],C=_.getTimezoneOffset(),L=new Date(_.getFullYear(),6,1).getTimezoneOffset(),G=new Date(_.getFullYear(),0,1).getTimezoneOffset(),oe=Math.min(G,L);return 0>B?(re(),Re)[p+32>>>2>>>0]=+(L!=G&&oe==C):0<B!=(oe==C)&&(L=Math.max(G,L),_.setTime(_.getTime()+6e4*((0<B?oe:L)-C))),(re(),Re)[p+24>>>2>>>0]=_.getDay(),B=(oa(_.getFullYear())?Jt:ua)[_.getMonth()]+_.getDate()-1|0,(re(),Re)[p+28>>>2>>>0]=B,(re(),Re)[p>>>2>>>0]=_.getSeconds(),(re(),Re)[p+4>>>2>>>0]=_.getMinutes(),(re(),Re)[p+8>>>2>>>0]=_.getHours(),(re(),Re)[p+12>>>2>>>0]=_.getDate(),(re(),Re)[p+16>>>2>>>0]=_.getMonth(),(re(),Re)[p+20>>>2>>>0]=_.getYear(),p=_.getTime(),BigInt(isNaN(p)?-1:p/1e3)}function or(p,_,B,C,L,G,oe){return E?ct(16,1,p,_,B,C,L,G,oe):-52}function ur(p,_,B,C,L,G){if(E)return ct(17,1,p,_,B,C,L,G)}var jt={},Oi=()=>performance.timeOrigin+performance.now();function ci(p,_){if(E)return ct(18,1,p,_);if(jt[p]&&(clearTimeout(jt[p].id),delete jt[p]),!_)return 0;var B=setTimeout(()=>{delete jt[p],Wr(()=>Ma(p,performance.timeOrigin+performance.now()))},_);return jt[p]={id:B,wc:_},0}var gr=(p,_,B)=>{var C=(re(),et);if(_>>>=0,0<B){var L=_;B=_+B-1;for(var G=0;G<p.length;++G){var oe=p.codePointAt(G);if(127>=oe){if(_>=B)break;C[_++>>>0]=oe}else if(2047>=oe){if(_+1>=B)break;C[_++>>>0]=192|oe>>6,C[_++>>>0]=128|63&oe}else if(65535>=oe){if(_+2>=B)break;C[_++>>>0]=224|oe>>12,C[_++>>>0]=128|oe>>6&63,C[_++>>>0]=128|63&oe}else{if(_+3>=B)break;C[_++>>>0]=240|oe>>18,C[_++>>>0]=128|oe>>12&63,C[_++>>>0]=128|oe>>6&63,C[_++>>>0]=128|63&oe,G++}}C[_>>>0]=0,p=_-L}else p=0;return p};function zi(p,_,B,C){p>>>=0,_>>>=0,B>>>=0,C>>>=0;var L=new Date().getFullYear(),G=new Date(L,0,1).getTimezoneOffset();L=new Date(L,6,1).getTimezoneOffset();var oe=Math.max(G,L);(re(),Ye)[p>>>2>>>0]=60*oe,(re(),Re)[_>>>2>>>0]=+(G!=L),p=(_=Se=>{var Ue=Math.abs(Se);return`UTC${0<=Se?"-":"+"}${String(Math.floor(Ue/60)).padStart(2,"0")}${String(Ue%60).padStart(2,"0")}`})(G),_=_(L),L<G?(gr(p,B,17),gr(_,C,17)):(gr(p,C,17),gr(_,B,17))}var la=()=>Date.now();function Ce(p,_,B){return B>>>=0,0<=p&&3>=p?(p===0?p=Date.now():p=performance.timeOrigin+performance.now(),p=Math.round(1e6*p),(re(),tt)[B>>>3>>>0]=BigInt(p),0):28}var Or=[];function Ri(p,_,B){p>>>=0,_>>>=0,B>>>=0,Or.length=0;for(var C;C=(re(),et)[_++>>>0];){var L=C!=105;B+=(L&=C!=112)&&B%8?4:0,Or.push(C==112?(re(),Ye)[B>>>2>>>0]:C==106?(re(),tt)[B>>>3>>>0]:C==105?(re(),Re)[B>>>2>>>0]:(re(),ut)[B>>>3>>>0]),B+=L?8:4}return Vr[p](...Or)}var za=()=>{};function da(p,_){return ce(Ai(p>>>0,_>>>0))}var pa=()=>{throw hr+=1,"unwind"};function Lr(){return 4294901760}var ca=()=>navigator.hardwareConcurrency,$r={},Ke=p=>{for(var _=0,B=0;B<p.length;++B){var C=p.charCodeAt(B);127>=C?_++:2047>=C?_+=2:55296<=C&&57343>=C?(_+=4,++B):_+=3}return _},er=p=>{var _;return(_=/\bwasm-function\[\d+\]:(0x[0-9a-f]+)/.exec(p))?+_[1]:(_=/:(\d+):\d+(?:\)|$)/.exec(p))?2147483648|+_[1]:0},Bi=p=>{for(var _ of p)(p=er(_))&&($r[p]=_)};function xr(){var p=Error().stack.toString().split(`
`);return p[0]=="Error"&&p.shift(),Bi(p),$r.dc=er(p[3]),$r.jc=p,$r.dc}function Z(p){if(!(p=$r[p>>>0]))return 0;var _;if(_=/^\s+at .*\.wasm\.(.*) \(.*\)$/.exec(p))p=_[1];else if(_=/^\s+at (.*) \(.*\)$/.exec(p))p=_[1];else{if(!(_=/^(.+?)@/.exec(p)))return 0;p=_[1]}Zr(Z.ec??0),_=Ke(p)+1;var B=zr(_);return B&&gr(p,B,_),Z.ec=B,Z.ec}function Tr(p){p>>>=0;var _=(re(),et).length;if(p<=_||4294901760<p)return!1;for(var B=1;4>=B;B*=2){var C=_*(1+.2/B);C=Math.min(C,p+100663296);e:{C=(Math.min(4294901760,65536*Math.ceil(Math.max(p,C)/65536))-_r.buffer.byteLength+65535)/65536|0;try{_r.grow(C),yt();var L=1;break e}catch{}L=void 0}if(L)return!0}return!1}function Ra(p,_,B){if(p>>>=0,_>>>=0,$r.dc==p)var C=$r.jc;else(C=Error().stack.toString().split(`
`))[0]=="Error"&&C.shift(),Bi(C);for(var L=3;C[L]&&er(C[L])!=p;)++L;for(p=0;p<B&&C[p+L];++p)(re(),Re)[_+4*p>>>2>>>0]=er(C[p+L]);return p}var Mi,fi={},Me=()=>{var C;if(!Mi){var p,_={USER:"web_user",LOGNAME:"web_user",PATH:"/",PWD:"/",HOME:"/home/web_user",LANG:(((C=globalThis.navigator)==null?void 0:C.language)??"C").replace("-","_")+".UTF-8",_:"./this.program"};for(p in fi)fi[p]===void 0?delete _[p]:_[p]=fi[p];var B=[];for(p in _)B.push(`${p}=${_[p]}`);Mi=B}return Mi};function hi(p,_){if(E)return ct(19,1,p,_);p>>>=0,_>>>=0;var B,C=0,L=0;for(B of Me()){var G=_+C;(re(),Ye)[p+L>>>2>>>0]=G,C+=gr(B,G,1/0)+1,L+=4}return 0}function Di(p,_){if(E)return ct(20,1,p,_);p>>>=0,_>>>=0;var B=Me();for(var C of((re(),Ye)[p>>>2>>>0]=B.length,p=0,B))p+=Ke(C)+1;return(re(),Ye)[_>>>2>>>0]=p,0}function Pi(p){return E?ct(21,1,p):52}function pr(p,_,B,C,L){return E?ct(22,1,p,_,B,C,L):52}function Vt(p,_,B,C){return E?ct(23,1,p,_,B,C):52}function Nr(p,_,B,C){return E?ct(24,1,p,_,B,C):70}var Hr=[null,[],[]];function Kr(p,_,B,C){if(E)return ct(25,1,p,_,B,C);_>>>=0,B>>>=0,C>>>=0;for(var L=0,G=0;G<B;G++){var oe=(re(),Ye)[_>>>2>>>0],Se=(re(),Ye)[_+4>>>2>>>0];_+=8;for(var Ue=0;Ue<Se;Ue++){var Qe=p,mt=(re(),et)[oe+Ue>>>0],Lt=Hr[Qe];mt===0||mt===10?((Qe===1?le:ce)(Pr(Lt)),Lt.length=0):Lt.push(mt)}L+=Se}return(re(),Ye)[C>>>2>>>0]=L,0}function mi(p){return p>>>0}E||(function(){for(var p=h.numThreads-1;p--;)St();Tt.push(async()=>{var _=(async function(){if(!E)return Promise.all(pt.map(ii))})();Bt++,await _,--Bt==0&&fr&&(_=fr,fr=null,_())})})(),E||(_r=new WebAssembly.Memory({initial:256,maximum:65536,shared:!0}),yt()),h.wasmBinary&&(W=h.wasmBinary),h.stackSave=()=>Fe(),h.stackRestore=p=>Ve(p),h.stackAlloc=p=>yi(p),h.setValue=function(p,_,B="i8"){switch(B.endsWith("*")&&(B="*"),B){case"i1":case"i8":(re(),we)[p>>>0]=_;break;case"i16":(re(),ge)[p>>>1>>>0]=_;break;case"i32":(re(),Re)[p>>>2>>>0]=_;break;case"i64":(re(),tt)[p>>>3>>>0]=BigInt(_);break;case"float":(re(),Xt)[p>>>2>>>0]=_;break;case"double":(re(),ut)[p>>>3>>>0]=_;break;case"*":(re(),Ye)[p>>>2>>>0]=_;break;default:Ne(`invalid type for setValue: ${B}`)}},h.getValue=function(p,_="i8"){switch(_.endsWith("*")&&(_="*"),_){case"i1":case"i8":return(re(),we)[p>>>0];case"i16":return(re(),ge)[p>>>1>>>0];case"i32":return(re(),Re)[p>>>2>>>0];case"i64":return(re(),tt)[p>>>3>>>0];case"float":return(re(),Xt)[p>>>2>>>0];case"double":return(re(),ut)[p>>>3>>>0];case"*":return(re(),Ye)[p>>>2>>>0];default:Ne(`invalid type for getValue: ${_}`)}},h.UTF8ToString=Ai,h.stringToUTF8=gr,h.lengthBytesUTF8=Ke;var Fr,Zr,zr,Er,Ba,Xr,fa,Ui,Ma,Li,qe,Rr,gi,Ve,yi,Fe,Ni,wi,ha,Da,Pa,He,xt=[vt,Ut,ea,ra,si,ia,oi,aa,ui,na,li,di,Ur,vr,pi,sa,or,ur,ci,hi,Di,Pi,pr,Vt,Nr,Kr],Vr={1078380:(p,_,B,C,L)=>{if(h===void 0||!h.$b)return 1;if((p=Ai(Number(p>>>0))).startsWith("./")&&(p=p.substring(2)),!(p=h.$b.get(p)))return 2;if(_=Number(_>>>0),B=Number(B>>>0),C=Number(C>>>0),_+B>p.byteLength)return 3;try{let G=p.subarray(_,_+B);switch(L){case 0:(re(),et).set(G,C>>>0);break;case 1:h.pc?h.pc(C,G):h.sc(C,G);break;default:return 4}return 0}catch{return 4}},1079204:()=>typeof navigator<"u"&&navigator.qc?1:0,1079276:()=>typeof wasmOffsetConverter<"u"};function bi(){return typeof wasmOffsetConverter<"u"}function Ot(p,_,B,C){var L=Fe();try{return Xe(p)(_,B,C)}catch(G){if(Ve(L),G!==G+0)throw G;qe(1,0)}}function Mt(p,_,B){var C=Fe();try{return Xe(p)(_,B)}catch(L){if(Ve(C),L!==L+0)throw L;qe(1,0)}}function $e(p){var _=Fe();try{Xe(p)()}catch(B){if(Ve(_),B!==B+0)throw B;qe(1,0)}}function _t(p,_){var B=Fe();try{return Xe(p)(_)}catch(C){if(Ve(B),C!==C+0)throw C;qe(1,0)}}function Ua(p,_,B){var C=Fe();try{Xe(p)(_,B)}catch(L){if(Ve(C),L!==L+0)throw L;qe(1,0)}}function _i(p,_,B,C){var L=Fe();try{return Xe(p)(_,B,C)}catch(G){if(Ve(L),G!==G+0)throw G;qe(1,0)}}function f(p,_){var B=Fe();try{Xe(p)(_)}catch(C){if(Ve(B),C!==C+0)throw C;qe(1,0)}}function y(p,_,B,C,L,G,oe){var Se=Fe();try{return Xe(p)(_,B,C,L,G,oe)}catch(Ue){if(Ve(Se),Ue!==Ue+0)throw Ue;qe(1,0)}}function A(p,_,B,C,L,G){var oe=Fe();try{Xe(p)(_,B,C,L,G)}catch(Se){if(Ve(oe),Se!==Se+0)throw Se;qe(1,0)}}function $(p,_,B,C){var L=Fe();try{Xe(p)(_,B,C)}catch(G){if(Ve(L),G!==G+0)throw G;qe(1,0)}}function k(p,_,B,C,L){var G=Fe();try{Xe(p)(_,B,C,L)}catch(oe){if(Ve(G),oe!==oe+0)throw oe;qe(1,0)}}function j(p,_,B,C,L,G,oe){var Se=Fe();try{Xe(p)(_,B,C,L,G,oe)}catch(Ue){if(Ve(Se),Ue!==Ue+0)throw Ue;qe(1,0)}}function te(p,_,B,C,L,G,oe){var Se=Fe();try{Xe(p)(_,B,C,L,G,oe)}catch(Ue){if(Ve(Se),Ue!==Ue+0)throw Ue;qe(1,0)}}function F(p,_,B,C,L,G,oe,Se){var Ue=Fe();try{Xe(p)(_,B,C,L,G,oe,Se)}catch(Qe){if(Ve(Ue),Qe!==Qe+0)throw Qe;qe(1,0)}}function K(p,_,B,C,L){var G=Fe();try{return Xe(p)(_,B,C,L)}catch(oe){if(Ve(G),oe!==oe+0)throw oe;qe(1,0)}}function X(p,_,B){var C=Fe();try{return Xe(p)(_,B)}catch(L){if(Ve(C),L!==L+0)throw L;qe(1,0)}}function ne(p,_,B,C,L,G,oe,Se){var Ue=Fe();try{Xe(p)(_,B,C,L,G,oe,Se)}catch(Qe){if(Ve(Ue),Qe!==Qe+0)throw Qe;qe(1,0)}}function de(p,_,B,C,L,G,oe,Se,Ue,Qe,mt,Lt){var Gt=Fe();try{Xe(p)(_,B,C,L,G,oe,Se,Ue,Qe,mt,Lt)}catch(tr){if(Ve(Gt),tr!==tr+0)throw tr;qe(1,0)}}function pe(p,_,B){var C=Fe();try{return Xe(p)(_,B)}catch(L){if(Ve(C),L!==L+0)throw L;return qe(1,0),0n}}function fe(p,_,B,C,L,G,oe,Se,Ue){var Qe=Fe();try{Xe(p)(_,B,C,L,G,oe,Se,Ue)}catch(mt){if(Ve(Qe),mt!==mt+0)throw mt;qe(1,0)}}function ke(p){var _=Fe();try{return Xe(p)()}catch(B){if(Ve(_),B!==B+0)throw B;qe(1,0)}}function lt(p,_){var B=Fe();try{return Xe(p)(_)}catch(C){if(Ve(B),C!==C+0)throw C;return qe(1,0),0n}}function Je(p,_,B,C){var L=Fe();try{return Xe(p)(_,B,C)}catch(G){if(Ve(L),G!==G+0)throw G;qe(1,0)}}function Pe(p,_,B,C,L,G,oe){var Se=Fe();try{Xe(p)(_,B,C,L,G,oe)}catch(Ue){if(Ve(Se),Ue!==Ue+0)throw Ue;qe(1,0)}}function Be(p){var _=Fe();try{return Xe(p)()}catch(B){if(Ve(_),B!==B+0)throw B;return qe(1,0),0n}}function st(p,_,B,C,L){var G=Fe();try{return Xe(p)(_,B,C,L)}catch(oe){if(Ve(G),oe!==oe+0)throw oe;qe(1,0)}}function Ft(p,_,B,C,L,G){var oe=Fe();try{return Xe(p)(_,B,C,L,G)}catch(Se){if(Ve(oe),Se!==Se+0)throw Se;qe(1,0)}}function yr(p,_,B,C,L,G){var oe=Fe();try{return Xe(p)(_,B,C,L,G)}catch(Se){if(Ve(oe),Se!==Se+0)throw Se;qe(1,0)}}function ht(p,_,B,C,L,G){var oe=Fe();try{return Xe(p)(_,B,C,L,G)}catch(Se){if(Ve(oe),Se!==Se+0)throw Se;qe(1,0)}}function rt(p,_,B,C,L,G,oe,Se){var Ue=Fe();try{return Xe(p)(_,B,C,L,G,oe,Se)}catch(Qe){if(Ve(Ue),Qe!==Qe+0)throw Qe;qe(1,0)}}function Ht(p,_,B,C,L){var G=Fe();try{return Xe(p)(_,B,C,L)}catch(oe){if(Ve(G),oe!==oe+0)throw oe;return qe(1,0),0n}}function wr(p,_,B,C){var L=Fe();try{return Xe(p)(_,B,C)}catch(G){if(Ve(L),G!==G+0)throw G;qe(1,0)}}function Zt(p,_,B,C){var L=Fe();try{return Xe(p)(_,B,C)}catch(G){if(Ve(L),G!==G+0)throw G;qe(1,0)}}function Fi(p,_,B,C,L,G,oe,Se,Ue,Qe,mt,Lt){var Gt=Fe();try{return Xe(p)(_,B,C,L,G,oe,Se,Ue,Qe,mt,Lt)}catch(tr){if(Ve(Gt),tr!==tr+0)throw tr;qe(1,0)}}function ma(p,_,B,C,L,G,oe,Se,Ue,Qe,mt){var Lt=Fe();try{Xe(p)(_,B,C,L,G,oe,Se,Ue,Qe,mt)}catch(Gt){if(Ve(Lt),Gt!==Gt+0)throw Gt;qe(1,0)}}function La(p,_,B,C,L,G,oe,Se,Ue,Qe,mt,Lt,Gt,tr,Nt,It){var Sr=Fe();try{Xe(p)(_,B,C,L,G,oe,Se,Ue,Qe,mt,Lt,Gt,tr,Nt,It)}catch(ya){if(Ve(Sr),ya!==ya+0)throw ya;qe(1,0)}}function cr(p,_,B){var C=Fe();try{return Xe(p)(_,B)}catch(L){if(Ve(C),L!==L+0)throw L;qe(1,0)}}function Na(p,_,B){var C=Fe();try{return Xe(p)(_,B)}catch(L){if(Ve(C),L!==L+0)throw L;qe(1,0)}}function Fa(p,_,B,C){var L=Fe();try{Xe(p)(_,B,C)}catch(G){if(Ve(L),G!==G+0)throw G;qe(1,0)}}function zt(){if(0<Bt)fr=zt;else if(E)Y==null||Y(h),lr();else{for(var p=Tt;0<p.length;)p.shift()(h);0<Bt?fr=zt:(h.calledRun=!0,be||(lr(),Y==null||Y(h)))}}return E||(He=await ri(),zt()),h.PTR_SIZE=4,Ze?h:new Promise((p,_)=>{Y=p,ae=_})}var bm,Th,Ey=nt(()=>{"use strict";var d,h;bm=xh,Th=(h=(d=globalThis.self)==null?void 0:d.name)==null?void 0:h.startsWith("em-pthread"),Th&&xh()}),Lo,Xo,Eh,Br,_m,os,Sh,kh,No,Ih,Fo,vm,Vo,$m,lu=nt(()=>{"use strict";uu(),Lo=typeof location>"u"?void 0:location.origin,Xo=import.meta.url>"file:"&&import.meta.url<"file;",Eh=()=>{if(Xo){let d=URL;return new URL(new d("ort.wasm.bundle.min.mjs",import.meta.url).href,Lo).href}return import.meta.url},Br=Eh(),_m=()=>{if(Br&&!Br.startsWith("blob:"))return Br.substring(0,Br.lastIndexOf("/")+1)},os=(d,h)=>{try{let S=h??Br;return(S?new URL(d,S):new URL(d)).origin===Lo}catch{return!1}},Sh=(d,h)=>{let S=h??Br;try{return(S?new URL(d,S):new URL(d)).href}catch{return}},kh=(d,h)=>`${h??"./"}${d}`,No=async d=>{let h=await(await fetch(d,{credentials:"same-origin"})).blob();return URL.createObjectURL(h)},Ih=async d=>(await import(d)).default,Fo=(Ty(),Zo(gm)).default,vm=async()=>{if(!Br)throw new Error("Failed to load proxy worker: cannot determine the script source URL.");if(os(Br))return[void 0,Fo()];let d=await No(Br);return[d,Fo(d)]},Vo=(Ey(),Zo(wm)).default,$m=async(d,h,S,O)=>{let E=Vo&&!(d||h);if(E)if(Br)E=os(Br)||O&&!S;else if(O&&!S)E=!0;else throw new Error("cannot determine the script source URL.");if(E)return[void 0,Vo];{let U="ort-wasm-simd-threaded.mjs",N=d??Sh(U,h),z=S&&N&&!os(N,h),x=z?await No(N):N??kh(U,h);return[z?x:void 0,await Ih(x)]}}}),qo,us,Nn,Go,Ah,Ch,Oh,du,Et,hn=nt(()=>{"use strict";lu(),us=!1,Nn=!1,Go=!1,Ah=()=>{if(typeof SharedArrayBuffer>"u")return!1;try{return typeof MessageChannel<"u"&&new MessageChannel().port1.postMessage(new SharedArrayBuffer(1)),WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,5,4,1,3,1,1,10,11,1,9,0,65,0,254,16,2,0,26,11]))}catch{return!1}},Ch=()=>{try{return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,10,30,1,28,0,65,0,253,15,253,12,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,253,186,1,26,11]))}catch{return!1}},Oh=()=>{try{return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,19,1,17,0,65,1,253,15,65,2,253,15,65,3,253,15,253,147,2,11]))}catch{return!1}},du=async d=>{if(us)return Promise.resolve();if(Nn)throw new Error("multiple calls to 'initializeWebAssembly()' detected.");if(Go)throw new Error("previous call to 'initializeWebAssembly()' failed.");Nn=!0;let h=d.initTimeout,S=d.numThreads;if(d.simd!==!1){if(d.simd==="relaxed"){if(!Oh())throw new Error("Relaxed WebAssembly SIMD is not supported in the current environment.")}else if(!Ch())throw new Error("WebAssembly SIMD is not supported in the current environment.")}let O=Ah();S>1&&!O&&(typeof self<"u"&&!self.crossOriginIsolated&&console.warn("env.wasm.numThreads is set to "+S+", but this will not work unless you enable crossOriginIsolated mode. See https://web.dev/cross-origin-isolation-guide/ for more info."),console.warn("WebAssembly multi-threading is not supported in the current environment. Falling back to single-threading."),d.numThreads=S=1);let E=d.wasmPaths,U=typeof E=="string"?E:void 0,N=E==null?void 0:E.mjs,z=(N==null?void 0:N.href)??N,x=E==null?void 0:E.wasm,q=(x==null?void 0:x.href)??x,W=d.wasmBinary,[ee,Q]=await $m(z,U,S>1,!!W||!!q),Y=!1,ae=[];if(h>0&&ae.push(new Promise(ue=>{setTimeout(()=>{Y=!0,ue()},h)})),ae.push(new Promise((ue,xe)=>{let ye={numThreads:S};if(W)ye.wasmBinary=W,ye.locateFile=le=>le;else if(q||U)ye.locateFile=le=>q??U+le;else if(z&&z.indexOf("blob:")!==0)ye.locateFile=le=>new URL(le,z).href;else if(ee){let le=_m();le&&(ye.locateFile=ce=>le+ce)}Q(ye).then(le=>{Nn=!1,us=!0,qo=le,ue(),ee&&URL.revokeObjectURL(ee)},le=>{Nn=!1,Go=!0,xe(le)})})),await Promise.race(ae),Y)throw new Error(`WebAssembly backend initializing failed due to timeout: ${h}ms`)},Et=()=>{if(us&&qo)return qo;throw new Error("WebAssembly is not initialized yet.")}}),ei,hs,gt,pu=nt(()=>{"use strict";hn(),ei=(d,h)=>{let S=Et(),O=S.lengthBytesUTF8(d)+1,E=S._malloc(O);return S.stringToUTF8(d,E,O),h.push(E),E},hs=(d,h,S,O)=>{if(typeof d=="object"&&d!==null){if(S.has(d))throw new Error("Circular reference in options");S.add(d)}Object.entries(d).forEach(([E,U])=>{let N=h?h+E:E;if(typeof U=="object")hs(U,N+".",S,O);else if(typeof U=="string"||typeof U=="number")O(N,U.toString());else if(typeof U=="boolean")O(N,U?"1":"0");else throw new Error(`Can't handle extra config type: ${typeof U}`)})},gt=d=>{let h=Et(),S=h.stackSave();try{let O=h.PTR_SIZE,E=h.stackAlloc(2*O);h._OrtGetLastError(E,E+O);let U=Number(h.getValue(E,O===4?"i32":"i64")),N=h.getValue(E+O,"*"),z=N?h.UTF8ToString(N):"";throw new Error(`${d} ERROR_CODE: ${U}, ERROR_MESSAGE: ${z}`)}finally{h.stackRestore(S)}}}),xm,Sy=nt(()=>{"use strict";hn(),pu(),xm=(d,h)=>{let S=Et(),O=0,E=[],U=d||{};try{if((d==null?void 0:d.logSeverityLevel)===void 0)U.logSeverityLevel=2;else if(typeof d.logSeverityLevel!="number"||!Number.isInteger(d.logSeverityLevel)||d.logSeverityLevel<0||d.logSeverityLevel>4)throw new Error(`log severity level is not valid: ${d.logSeverityLevel}`);if((d==null?void 0:d.logVerbosityLevel)===void 0)U.logVerbosityLevel=0;else if(typeof d.logVerbosityLevel!="number"||!Number.isInteger(d.logVerbosityLevel))throw new Error(`log verbosity level is not valid: ${d.logVerbosityLevel}`);(d==null?void 0:d.terminate)===void 0&&(U.terminate=!1);let N=0;(d==null?void 0:d.tag)!==void 0&&(N=ei(d.tag,E)),O=S._OrtCreateRunOptions(U.logSeverityLevel,U.logVerbosityLevel,!!U.terminate,N),O===0&&gt("Can't create run options."),(d==null?void 0:d.extra)!==void 0&&hs(d.extra,"",new WeakSet,(z,x)=>{let q=ei(z,E),W=ei(x,E);S._OrtAddRunConfigEntry(O,q,W)!==0&&gt(`Can't set a run config entry: ${z} - ${x}.`)});for(let z of h)S._OrtRunOptionsAddActiveLoraAdapter(O,z)!==0&&gt("Can't add an active LoRA adapter.");return[O,E]}catch(N){throw O!==0&&S._OrtReleaseRunOptions(O),E.forEach(z=>S._free(z)),N}}}),zh,Rh,Bh,Ya,Mh,Tm,ky=nt(()=>{"use strict";hn(),pu(),zh=d=>{switch(d){case"disabled":return 0;case"basic":return 1;case"extended":return 2;case"layout":return 3;case"all":return 99;default:throw new Error(`unsupported graph optimization level: ${d}`)}},Rh=d=>{switch(d){case"sequential":return 0;case"parallel":return 1;default:throw new Error(`unsupported execution mode: ${d}`)}},Bh=d=>{d.extra||(d.extra={}),d.extra.session||(d.extra.session={});let h=d.extra.session;h.use_ort_model_bytes_directly||(h.use_ort_model_bytes_directly="1"),d.executionProviders&&d.executionProviders.some(S=>(typeof S=="string"?S:S.name)==="webgpu")&&(d.enableMemPattern=!1)},Ya=(d,h,S,O)=>{let E=ei(h,O),U=ei(S,O);Et()._OrtAddSessionConfigEntry(d,E,U)!==0&&gt(`Can't set a session config entry: ${h} - ${S}.`)},Mh=async(d,h,S)=>{let O=h.executionProviders;for(let E of O){let U=typeof E=="string"?E:E.name,N=[],z;switch(U){case"webnn":if(U="WEBNN",Ya(d,"session.disable_quant_qdq","1",S),Ya(d,"session.disable_qdq_constant_folding","1",S),typeof E!="string"){let Q=E==null?void 0:E.deviceType;Q&&Ya(d,"deviceType",Q,S)}break;case"webgpu":if(U="JS",typeof E!="string"){let Q=E;if(Q!=null&&Q.preferredLayout){if(Q.preferredLayout!=="NCHW"&&Q.preferredLayout!=="NHWC")throw new Error(`preferredLayout must be either 'NCHW' or 'NHWC': ${Q.preferredLayout}`);Ya(d,"preferredLayout",Q.preferredLayout,S)}}break;case"wasm":case"cpu":continue;default:throw new Error(`not supported execution provider: ${U}`)}let x=N.length,q=0,W=0;if(x>0){q=Et()._malloc(x*Et().PTR_SIZE),S.push(q),W=Et()._malloc(x*Et().PTR_SIZE),S.push(W);for(let Q=0;Q<x;Q++)Et().setValue(q+Q*Et().PTR_SIZE,N[Q][0],"*"),Et().setValue(W+Q*Et().PTR_SIZE,N[Q][1],"*")}let ee;if(z===void 0){let Q=ei(U,S);ee=await Et()._OrtAppendExecutionProvider(d,Q,q,W,x)}ee!==0&&gt(`Can't append execution provider: ${U}.`)}},Tm=async d=>{let h=Et(),S=0,O=[],E=d||{};Bh(E);try{let U=zh(E.graphOptimizationLevel??"all"),N=Rh(E.executionMode??"sequential"),z=typeof E.logId=="string"?ei(E.logId,O):0,x=E.logSeverityLevel??2;if(!Number.isInteger(x)||x<0||x>4)throw new Error(`log severity level is not valid: ${x}`);let q=E.logVerbosityLevel??0;if(!Number.isInteger(q)||q<0||q>4)throw new Error(`log verbosity level is not valid: ${q}`);let W=typeof E.optimizedModelFilePath=="string"?ei(E.optimizedModelFilePath,O):0;if(S=h._OrtCreateSessionOptions(U,!!E.enableCpuMemArena,!!E.enableMemPattern,N,!!E.enableProfiling,0,z,x,q,W),S===0&&gt("Can't create session options."),E.executionProviders&&await Mh(S,E,O),E.enableGraphCapture!==void 0){if(typeof E.enableGraphCapture!="boolean")throw new Error(`enableGraphCapture must be a boolean value: ${E.enableGraphCapture}`);Ya(S,"enableGraphCapture",E.enableGraphCapture.toString(),O)}if(E.freeDimensionOverrides)for(let[ee,Q]of Object.entries(E.freeDimensionOverrides)){if(typeof ee!="string")throw new Error(`free dimension override name must be a string: ${ee}`);if(typeof Q!="number"||!Number.isInteger(Q)||Q<0)throw new Error(`free dimension override value must be a non-negative integer: ${Q}`);let Y=ei(ee,O);h._OrtAddFreeDimensionOverride(S,Y,Q)!==0&&gt(`Can't set a free dimension override: ${ee} - ${Q}.`)}return E.extra!==void 0&&hs(E.extra,"",new WeakSet,(ee,Q)=>{Ya(S,ee,Q,O)}),[S,O]}catch(U){throw S!==0&&h._OrtReleaseSessionOptions(S)!==0&&gt("Can't release session options."),O.forEach(N=>h._free(N)),U}}}),cn,cs,fn,Em,Sm,cu,fu,km,Im=nt(()=>{"use strict";cn=d=>{switch(d){case"int8":return 3;case"uint8":return 2;case"bool":return 9;case"int16":return 5;case"uint16":return 4;case"int32":return 6;case"uint32":return 12;case"float16":return 10;case"float32":return 1;case"float64":return 11;case"string":return 8;case"int64":return 7;case"uint64":return 13;case"int4":return 22;case"uint4":return 21;default:throw new Error(`unsupported data type: ${d}`)}},cs=d=>{switch(d){case 3:return"int8";case 2:return"uint8";case 9:return"bool";case 5:return"int16";case 4:return"uint16";case 6:return"int32";case 12:return"uint32";case 10:return"float16";case 1:return"float32";case 11:return"float64";case 8:return"string";case 7:return"int64";case 13:return"uint64";case 22:return"int4";case 21:return"uint4";default:throw new Error(`unsupported data type: ${d}`)}},fn=(d,h)=>{let S=[-1,4,1,1,2,2,4,8,-1,1,2,8,4,8,-1,-1,-1,-1,-1,-1,-1,.5,.5][d],O=typeof h=="number"?h:h.reduce((E,U)=>E*U,1);return S>0?Math.ceil(O*S):void 0},Em=d=>{switch(d){case"float16":return typeof Float16Array<"u"?Float16Array:Uint16Array;case"float32":return Float32Array;case"uint8":return Uint8Array;case"int8":return Int8Array;case"uint16":return Uint16Array;case"int16":return Int16Array;case"int32":return Int32Array;case"bool":return Uint8Array;case"float64":return Float64Array;case"uint32":return Uint32Array;case"int64":return BigInt64Array;case"uint64":return BigUint64Array;default:throw new Error(`unsupported type: ${d}`)}},Sm=d=>{switch(d){case"verbose":return 0;case"info":return 1;case"warning":return 2;case"error":return 3;case"fatal":return 4;default:throw new Error(`unsupported logging level: ${d}`)}},cu=d=>d==="float32"||d==="float16"||d==="int32"||d==="int64"||d==="uint32"||d==="uint8"||d==="bool"||d==="uint4"||d==="int4",fu=d=>d==="float32"||d==="float16"||d==="int32"||d==="int64"||d==="uint32"||d==="uint64"||d==="int8"||d==="uint8"||d==="bool"||d==="uint4"||d==="int4",km=d=>{switch(d){case"none":return 0;case"cpu":return 1;case"cpu-pinned":return 2;case"texture":return 3;case"gpu-buffer":return 4;case"ml-tensor":return 5;default:throw new Error(`unsupported data location: ${d}`)}}}),ws,hu=nt(()=>{"use strict";uu(),ws=async d=>{if(typeof d=="string"){let h=await fetch(d);if(!h.ok)throw new Error(`failed to load external data file: ${d}`);let S=h.headers.get("Content-Length"),O=S?parseInt(S,10):0;if(O<1073741824)return new Uint8Array(await h.arrayBuffer());{if(!h.body)throw new Error(`failed to load external data file: ${d}, no response body.`);let E=h.body.getReader(),U;try{U=new ArrayBuffer(O)}catch(z){if(z instanceof RangeError){let x=Math.ceil(O/65536);U=new WebAssembly.Memory({initial:x,maximum:x}).buffer}else throw z}let N=0;for(;;){let{done:z,value:x}=await E.read();if(z)break;let q=x.byteLength;new Uint8Array(U,N,q).set(x),N+=q}return new Uint8Array(U,0,O)}}else return d instanceof Blob?new Uint8Array(await d.arrayBuffer()):d instanceof Uint8Array?d:new Uint8Array(d)}}),Dh,mu,gu,Ja,Ph,Wo,ms,yu,wu,Fn,Uh,en,Am,Cm,jo,bu,_u,vu,Om=nt(()=>{"use strict";xa(),Sy(),ky(),Im(),hn(),pu(),hu(),Dh=(d,h)=>{Et()._OrtInit(d,h)!==0&&gt("Can't initialize onnxruntime.")},mu=async d=>{Dh(d.wasm.numThreads,Sm(d.logLevel))},gu=async(d,h)=>{var O,E;(E=(O=Et()).asyncInit)==null||E.call(O);let S=d.webgpu.adapter;if(h==="webgpu"){if(typeof navigator>"u"||!navigator.gpu)throw new Error("WebGPU is not supported in current environment");if(S){if(typeof S.limits!="object"||typeof S.features!="object"||typeof S.requestDevice!="function")throw new Error("Invalid GPU adapter set in `env.webgpu.adapter`. It must be a GPUAdapter object.")}else{let U=d.webgpu.powerPreference;if(U!==void 0&&U!=="low-power"&&U!=="high-performance")throw new Error(`Invalid powerPreference setting: "${U}"`);let N=d.webgpu.forceFallbackAdapter;if(N!==void 0&&typeof N!="boolean")throw new Error(`Invalid forceFallbackAdapter setting: "${N}"`);if(S=await navigator.gpu.requestAdapter({powerPreference:U,forceFallbackAdapter:N}),!S)throw new Error('Failed to get GPU adapter. You may need to enable flag "--enable-unsafe-webgpu" if you are using Chrome.')}}if(h==="webnn"&&(typeof navigator>"u"||!navigator.ml))throw new Error("WebNN is not supported in current environment")},Ja=new Map,Ph=d=>{let h=Et(),S=h.stackSave();try{let O=h.PTR_SIZE,E=h.stackAlloc(2*O);h._OrtGetInputOutputCount(d,E,E+O)!==0&&gt("Can't get session input/output count.");let U=O===4?"i32":"i64";return[Number(h.getValue(E,U)),Number(h.getValue(E+O,U))]}finally{h.stackRestore(S)}},Wo=(d,h)=>{let S=Et(),O=S.stackSave(),E=0;try{let U=S.PTR_SIZE,N=S.stackAlloc(2*U);S._OrtGetInputOutputMetadata(d,h,N,N+U)!==0&&gt("Can't get session input/output metadata.");let z=Number(S.getValue(N,"*"));E=Number(S.getValue(N+U,"*"));let x=S.HEAP32[E/4];if(x===0)return[z,0];let q=S.HEAPU32[E/4+1],W=[];for(let ee=0;ee<q;ee++){let Q=Number(S.getValue(E+8+ee*U,"*"));W.push(Q!==0?S.UTF8ToString(Q):Number(S.getValue(E+8+(ee+q)*U,"*")))}return[z,x,W]}finally{S.stackRestore(O),E!==0&&S._OrtFree(E)}},ms=d=>{let h=Et(),S=h._malloc(d.byteLength);if(S===0)throw new Error(`Can't create a session. failed to allocate a buffer of size ${d.byteLength}.`);return h.HEAPU8.set(d,S),[S,d.byteLength]},yu=async(d,h)=>{var ee,Q,Y;let S,O,E=Et();Array.isArray(d)?[S,O]=d:d.buffer===E.HEAPU8.buffer?[S,O]=[d.byteOffset,d.byteLength]:[S,O]=ms(d);let U=0,N=0,z=0,x=[],q=[],W=[];try{if([N,x]=await Tm(h),(h==null?void 0:h.externalData)&&E.mountExternalData){let re=[];for(let Te of h.externalData){let we=typeof Te=="string"?Te:Te.path,et=typeof Te=="string"?Te:Te.data;re.push(ws(et).then(ge=>{E.mountExternalData(we,ge)}))}await Promise.all(re)}for(let re of(h==null?void 0:h.executionProviders)??[])if((typeof re=="string"?re:re.name)==="webnn"){if(E.shouldTransferToMLTensor=!1,typeof re!="string"){let Te=re,we=Te==null?void 0:Te.context,et=Te==null?void 0:Te.gpuDevice,ge=Te==null?void 0:Te.deviceType,Re=Te==null?void 0:Te.powerPreference;we?E.currentContext=we:et?E.currentContext=await E.webnnCreateMLContext(et):E.currentContext=await E.webnnCreateMLContext({deviceType:ge,powerPreference:Re})}else E.currentContext=await E.webnnCreateMLContext();break}U=await E._OrtCreateSession(S,O,N),(ee=E.webgpuOnCreateSession)==null||ee.call(E,U),U===0&&gt("Can't create a session."),(Q=E.jsepOnCreateSession)==null||Q.call(E),E.currentContext&&(E.webnnRegisterMLContext(U,E.currentContext),E.currentContext=void 0,E.shouldTransferToMLTensor=!0);let[ae,ue]=Ph(U),xe=!!(h!=null&&h.enableGraphCapture),ye=[],le=[],ce=[],be=[],Ge=[];for(let re=0;re<ae;re++){let[Te,we,et]=Wo(U,re);Te===0&&gt("Can't get an input name."),q.push(Te);let ge=E.UTF8ToString(Te);ye.push(ge),ce.push(we===0?{name:ge,isTensor:!1}:{name:ge,isTensor:!0,type:cs(we),shape:et})}for(let re=0;re<ue;re++){let[Te,we,et]=Wo(U,re+ae);Te===0&&gt("Can't get an output name."),W.push(Te);let ge=E.UTF8ToString(Te);le.push(ge),be.push(we===0?{name:ge,isTensor:!1}:{name:ge,isTensor:!0,type:cs(we),shape:et})}return Ja.set(U,[U,q,W,null,xe,!1]),[U,ye,le,ce,be]}catch(ae){throw q.forEach(ue=>E._OrtFree(ue)),W.forEach(ue=>E._OrtFree(ue)),z!==0&&E._OrtReleaseBinding(z)!==0&&gt("Can't release IO binding."),U!==0&&E._OrtReleaseSession(U)!==0&&gt("Can't release session."),ae}finally{E._free(S),N!==0&&E._OrtReleaseSessionOptions(N)!==0&&gt("Can't release session options."),x.forEach(ae=>E._free(ae)),(Y=E.unmountExternalData)==null||Y.call(E)}},wu=d=>{var x,q,W;let h=Et(),S=Ja.get(d);if(!S)throw new Error(`cannot release session. invalid session id: ${d}`);let[O,E,U,N,z]=S;N&&(z&&h._OrtClearBoundOutputs(N.handle)!==0&&gt("Can't clear bound outputs."),h._OrtReleaseBinding(N.handle)!==0&&gt("Can't release IO binding.")),(x=h.jsepOnReleaseSession)==null||x.call(h,d),(q=h.webnnOnReleaseSession)==null||q.call(h,d),(W=h.webgpuOnReleaseSession)==null||W.call(h,d),E.forEach(ee=>h._OrtFree(ee)),U.forEach(ee=>h._OrtFree(ee)),h._OrtReleaseSession(O)!==0&&gt("Can't release session."),Ja.delete(d)},Fn=new Map,Uh=1,en=new Map,Am=d=>{let h=Et(),S=h._malloc(d.byteLength);if(S===0)throw new Error(`Can't create a LoRA adapter. failed to allocate a buffer of size ${d.byteLength}.`);try{h.HEAPU8.set(d,S);let O=h._OrtCreateLoraAdapter(S,d.byteLength);O===0&&gt("Can't create a LoRA adapter.");let E=Uh++;return Fn.set(E,O),E}finally{h._free(S)}},Cm=d=>{let h=Et(),S=Fn.get(d);if(S===void 0)throw new Error(`cannot release LoRA adapter. invalid adapter id: ${d}`);if(en.has(d))throw new Error(`cannot release LoRA adapter. the adapter is used by a run in progress. adapter id: ${d}`);h._OrtReleaseLoraAdapter(S)!==0&&gt("Can't release LoRA adapter."),Fn.delete(d)},jo=async(d,h,S,O,E,U,N=!1)=>{if(!d){h.push(0);return}let z=Et(),x=z.PTR_SIZE,q=d[0],W=d[1],ee=d[3],Q=ee,Y,ae;if(q==="string"&&(ee==="gpu-buffer"||ee==="ml-tensor"))throw new Error("String tensor is not supported on GPU.");if(N&&ee!=="gpu-buffer")throw new Error(`External buffer must be provided for input/output index ${U} when enableGraphCapture is true.`);if(ee==="gpu-buffer"){let ye=d[2].gpuBuffer;ae=fn(cn(q),W);{let le=z.jsepRegisterBuffer;if(!le)throw new Error('Tensor location "gpu-buffer" is not supported without using WebGPU.');Y=le(O,U,ye,ae)}}else if(ee==="ml-tensor"){let ye=d[2].mlTensor;ae=fn(cn(q),W);let le=z.webnnRegisterMLTensor;if(!le)throw new Error('Tensor location "ml-tensor" is not supported without using WebNN.');Y=le(O,ye,cn(q),W)}else{let ye=d[2];if(Array.isArray(ye)){ae=x*ye.length,Y=z._malloc(ae),S.push(Y);for(let le=0;le<ye.length;le++){if(typeof ye[le]!="string")throw new TypeError(`tensor data at index ${le} is not a string`);z.setValue(Y+le*x,ei(ye[le],S),"*")}}else{let le=z.webnnIsGraphInput,ce=z.webnnIsGraphOutput;if(q!=="string"&&le&&ce){let be=z.UTF8ToString(E);if(le(O,be)||ce(O,be)){let Ge=cn(q);ae=fn(Ge,W),Q="ml-tensor";let re=z.webnnCreateTemporaryTensor,Te=z.webnnUploadTensor;if(!re||!Te)throw new Error('Tensor location "ml-tensor" is not supported without using WebNN.');let we=await re(O,Ge,W);Te(we,new Uint8Array(ye.buffer,ye.byteOffset,ye.byteLength)),Y=we}else ae=ye.byteLength,Y=z._malloc(ae),S.push(Y),z.HEAPU8.set(new Uint8Array(ye.buffer,ye.byteOffset,ae),Y)}else ae=ye.byteLength,Y=z._malloc(ae),S.push(Y),z.HEAPU8.set(new Uint8Array(ye.buffer,ye.byteOffset,ae),Y)}}let ue=z.stackSave(),xe=z.stackAlloc(4*W.length);try{W.forEach((le,ce)=>z.setValue(xe+ce*x,le,x===4?"i32":"i64"));let ye=z._OrtCreateTensor(cn(q),Y,ae,xe,W.length,km(Q));ye===0&&gt(`Can't create tensor for input/output. session=${O}, index=${U}.`),h.push(ye)}finally{z.stackRestore(ue)}},bu=async(d,h,S,O,E,U,N=[])=>{var ut,tt,je;let z=Et(),x=z.PTR_SIZE,q=Ja.get(d);if(!q)throw new Error(`cannot run inference. invalid session id: ${d}`);let W=q[0],ee=q[1],Q=q[2],Y=q[3],ae=q[4],ue=q[5],xe=[];if(N.length>0){if(Y)throw new Error("LoRA adapters are not supported for a session that uses IO binding, e.g. when an output is preferred to be on GPU, or when the WebNN execution provider produces an output.");for(let Ze of N){let yt=Fn.get(Ze);if(yt===void 0)throw new Error(`cannot run inference. invalid LoRA adapter id: ${Ze}`);xe.push(yt)}}let ye=h.length,le=O.length,ce=0,be=[],Ge=[],re=[],Te=[],we=[],et=z.stackSave(),ge=z.stackAlloc(ye*x),Re=z.stackAlloc(ye*x),Ye=z.stackAlloc(le*x),Xt=z.stackAlloc(le*x);try{for(let Ne of N)en.set(Ne,(en.get(Ne)??0)+1);[ce,be]=xm(U,xe),nn("wasm prepareInputOutputTensor");for(let Ne=0;Ne<ye;Ne++)await jo(S[Ne],Ge,Te,d,ee[h[Ne]],h[Ne],ae);for(let Ne=0;Ne<le;Ne++)await jo(E[Ne],re,Te,d,Q[O[Ne]],ye+O[Ne],ae);sn("wasm prepareInputOutputTensor");for(let Ne=0;Ne<ye;Ne++)z.setValue(ge+Ne*x,Ge[Ne],"*"),z.setValue(Re+Ne*x,ee[h[Ne]],"*");for(let Ne=0;Ne<le;Ne++)z.setValue(Ye+Ne*x,re[Ne],"*"),z.setValue(Xt+Ne*x,Q[O[Ne]],"*");(ut=z.jsepOnRunStart)==null||ut.call(z,W),(tt=z.webnnOnRunStart)==null||tt.call(z,W);let Ze;Ze=await z._OrtRun(W,Re,ge,ye,Xt,le,Ye,ce),Ze!==0&&gt("failed to call OrtRun().");let yt=[],lr=[];nn("wasm ProcessOutputTensor");for(let Ne=0;Ne<le;Ne++){let Kt=Number(z.getValue(Ye+Ne*x,"*"));if(Kt===re[Ne]||we.includes(re[Ne])){yt.push(E[Ne]),Kt!==re[Ne]&&z._OrtReleaseTensor(Kt)!==0&&gt("Can't release tensor.");continue}let ri=z.stackSave(),dr=z.stackAlloc(4*x),nr=!1,Tt,Bt=0;try{z._OrtGetTensorData(Kt,dr,dr+x,dr+2*x,dr+3*x)!==0&&gt(`Can't access output tensor data on index ${Ne}.`);let fr=x===4?"i32":"i64",Cr=Number(z.getValue(dr,fr));Bt=z.getValue(dr+x,"*");let hr=z.getValue(dr+x*2,"*"),ct=Number(z.getValue(dr+x*3,fr)),vt=[];for(let pt=0;pt<ct;pt++)vt.push(Number(z.getValue(hr+pt*x,fr)));z._OrtFree(hr)!==0&&gt("Can't free memory for tensor dims.");let Ut=vt.reduce((pt,ft)=>pt*ft,1);Tt=cs(Cr);let sr=Y==null?void 0:Y.outputPreferredLocations[O[Ne]];if(Tt==="string"){if(sr==="gpu-buffer"||sr==="ml-tensor")throw new Error("String tensor is not supported on GPU.");let pt=[];for(let ft=0;ft<Ut;ft++){let Qt=z.getValue(Bt+ft*x,"*"),mr=z.getValue(Bt+(ft+1)*x,"*"),Qi=ft===Ut-1?void 0:mr-Qt;pt.push(z.UTF8ToString(Qt,Qi))}yt.push([Tt,vt,pt,"cpu"])}else if(sr==="gpu-buffer"&&Ut>0){let pt=z.jsepGetBuffer;if(!pt)throw new Error('preferredLocation "gpu-buffer" is not supported without using WebGPU.');let ft=pt(Bt),Qt=fn(Cr,Ut);if(Qt===void 0||!cu(Tt))throw new Error(`Unsupported data type: ${Tt}`);nr=!0,yt.push([Tt,vt,{gpuBuffer:ft,download:z.jsepCreateDownloader(ft,Qt,Tt),dispose:()=>{z._OrtReleaseTensor(Kt)!==0&&gt("Can't release tensor.")}},"gpu-buffer"])}else if(sr==="ml-tensor"&&Ut>0){let pt=z.webnnEnsureTensor,ft=z.webnnIsGraphInputOutputTypeSupported;if(!pt||!ft)throw new Error('preferredLocation "ml-tensor" is not supported without using WebNN.');if(fn(Cr,Ut)===void 0||!fu(Tt))throw new Error(`Unsupported data type: ${Tt}`);if(!ft(d,Tt,!1))throw new Error(`preferredLocation "ml-tensor" for ${Tt} output is not supported by current WebNN Context.`);let Qt=await pt(d,Bt,Cr,vt,!1);nr=!0,yt.push([Tt,vt,{mlTensor:Qt,download:z.webnnCreateMLTensorDownloader(Bt,Tt),dispose:()=>{z.webnnReleaseTensorId(Bt),z._OrtReleaseTensor(Kt)}},"ml-tensor"])}else if(sr==="ml-tensor-cpu-output"&&Ut>0){let pt=z.webnnCreateMLTensorDownloader(Bt,Tt)(),ft=yt.length;nr=!0,lr.push((async()=>{let Qt=[ft,await pt];return z.webnnReleaseTensorId(Bt),z._OrtReleaseTensor(Kt),Qt})()),yt.push([Tt,vt,[],"cpu"])}else{let pt=Em(Tt),ft=new pt(Ut);new Uint8Array(ft.buffer,ft.byteOffset,ft.byteLength).set(z.HEAPU8.subarray(Bt,Bt+ft.byteLength)),yt.push([Tt,vt,ft,"cpu"])}}finally{z.stackRestore(ri),Tt==="string"&&Bt&&z._free(Bt),nr||z._OrtReleaseTensor(Kt)}}Y&&!ae&&(z._OrtClearBoundOutputs(Y.handle)!==0&&gt("Can't clear bound outputs."),Ja.set(d,[W,ee,Q,Y,ae,!1]));for(let[Ne,Kt]of await Promise.all(lr))yt[Ne][2]=Kt;return sn("wasm ProcessOutputTensor"),yt}finally{(je=z.webnnOnRunEnd)==null||je.call(z,W),z.stackRestore(et),Ge.forEach(Ze=>z._OrtReleaseTensor(Ze)),re.forEach(Ze=>z._OrtReleaseTensor(Ze)),Te.forEach(Ze=>z._free(Ze)),ce!==0&&z._OrtReleaseRunOptions(ce),be.forEach(Ze=>z._free(Ze));for(let Ze of N){let yt=en.get(Ze)-1;yt===0?en.delete(Ze):en.set(Ze,yt)}}},_u=d=>{let h=Et(),S=Ja.get(d);if(!S)throw new Error("invalid session id");let O=S[0],E=h._OrtEndProfiling(O);E===0&&gt("Can't get an profile file name."),h._OrtFree(E)},vu=d=>{let h=[];for(let S of d){let O=S[2];!Array.isArray(O)&&"buffer"in O&&h.push(O.buffer)}return h}}),xi,Ar,pn,Vn,qn,ls,Ho,ds,tn,rn,Lh,zm,Rm,Bm,Mm,Dm,Pm,Um,Lm,Nm,$u=nt(()=>{"use strict";xa(),Om(),hn(),lu(),hu(),xi=()=>!!Pt.wasm.proxy&&typeof document<"u",pn=!1,Vn=!1,qn=!1,ds=new Map,tn=(d,h)=>{let S=ds.get(d);S?S.push(h):ds.set(d,[h])},rn=()=>{if(pn||!Vn||qn||!Ar)throw new Error("worker not ready")},Lh=d=>{switch(d.data.type){case"init-wasm":pn=!1,d.data.err?(qn=!0,Ho[1](d.data.err)):(Vn=!0,Ho[0]()),ls&&(URL.revokeObjectURL(ls),ls=void 0);break;case"init-ep":case"copy-from":case"create":case"release":case"run":case"end-profiling":{let h=ds.get(d.data.type);d.data.err?h.shift()[1](d.data.err):h.shift()[0](d.data.out);break}default:}},zm=async()=>{if(!Vn){if(pn)throw new Error("multiple calls to 'initWasm()' detected.");if(qn)throw new Error("previous call to 'initWasm()' failed.");if(pn=!0,xi())return new Promise((d,h)=>{Ar==null||Ar.terminate(),vm().then(([S,O])=>{try{Ar=O,Ar.onerror=U=>h(U),Ar.onmessage=Lh,Ho=[d,h];let E={type:"init-wasm",in:Pt};!E.in.wasm.wasmPaths&&(S||Xo)&&(E.in.wasm.wasmPaths={wasm:new URL("/assets/ort-wasm-simd-threaded-qh98TCA_.wasm",import.meta.url).href}),Ar.postMessage(E),ls=S}catch(E){h(E)}},h)});try{await du(Pt.wasm),await mu(Pt),Vn=!0}catch(d){throw qn=!0,d}finally{pn=!1}}},Rm=async d=>{if(xi())return rn(),new Promise((h,S)=>{tn("init-ep",[h,S]);let O={type:"init-ep",in:{epName:d,env:Pt}};Ar.postMessage(O)});await gu(Pt,d)},Bm=async d=>xi()?(rn(),new Promise((h,S)=>{tn("copy-from",[h,S]);let O={type:"copy-from",in:{buffer:d}};Ar.postMessage(O,[d.buffer])})):ms(d),Mm=async(d,h)=>{if(xi()){if(h!=null&&h.preferredOutputLocation)throw new Error('session option "preferredOutputLocation" is not supported for proxy.');return rn(),new Promise((S,O)=>{tn("create",[S,O]);let E={type:"create",in:{model:d,options:{...h}}},U=[];d instanceof Uint8Array&&U.push(d.buffer),Ar.postMessage(E,U)})}else return yu(d,h)},Dm=async d=>{if(xi())return rn(),new Promise((h,S)=>{tn("release",[h,S]);let O={type:"release",in:d};Ar.postMessage(O)});wu(d)},Pm=async d=>{if(xi())throw new Error("LoRA adapter is not supported for proxy.");let h=typeof d=="string"?await ws(d):d;return Am(h)},Um=async d=>{if(xi())throw new Error("LoRA adapter is not supported for proxy.");Cm(d)},Lm=async(d,h,S,O,E,U,N)=>{if(xi()){if(N.length>0)throw new Error("LoRA adapter is not supported for proxy.");if(S.some(z=>z[3]!=="cpu"))throw new Error("input tensor on GPU is not supported for proxy.");if(E.some(z=>z))throw new Error("pre-allocated output tensor is not supported for proxy.");return rn(),new Promise((z,x)=>{tn("run",[z,x]);let q=S,W={type:"run",in:{sessionId:d,inputIndices:h,inputs:q,outputIndices:O,options:U}};Ar.postMessage(W,vu(q))})}else return bu(d,h,S,O,E,U,N)},Nm=async d=>{if(xi())return rn(),new Promise((h,S)=>{tn("end-profiling",[h,S]);let O={type:"end-profiling",in:d};Ar.postMessage(O)});_u(d)}}),xu,Fm=nt(()=>{"use strict";xa(),$u(),xu=class{async loadAdapter(d){Zi(),this.adapterId=await Pm(d),Xi()}async dispose(){return Um(this.adapterId)}}}),Ko,Nh,Vm,Iy=nt(()=>{"use strict";xa(),Fm(),$u(),Im(),uu(),hu(),Ko=(d,h)=>{switch(d.location){case"cpu":return[d.type,d.dims,d.data,"cpu"];case"gpu-buffer":return[d.type,d.dims,{gpuBuffer:d.gpuBuffer},"gpu-buffer"];case"ml-tensor":return[d.type,d.dims,{mlTensor:d.mlTensor},"ml-tensor"];default:throw new Error(`invalid data location: ${d.location} for ${h()}`)}},Nh=d=>{switch(d[3]){case"cpu":return new ti(d[0],d[2],d[1]);case"gpu-buffer":{let h=d[0];if(!cu(h))throw new Error(`not supported data type: ${h} for deserializing GPU tensor`);let{gpuBuffer:S,download:O,dispose:E}=d[2];return ti.fromGpuBuffer(S,{dataType:h,dims:d[1],download:O,dispose:E})}case"ml-tensor":{let h=d[0];if(!fu(h))throw new Error(`not supported data type: ${h} for deserializing MLTensor tensor`);let{mlTensor:S,download:O,dispose:E}=d[2];return ti.fromMLTensor(S,{dataType:h,dims:d[1],download:O,dispose:E})}default:throw new Error(`invalid data location: ${d[3]}`)}},Vm=class{async fetchModelAndCopyToWasmMemory(d){return Bm(await ws(d))}async loadModel(d,h){Zi();let S;typeof d=="string"?S=await this.fetchModelAndCopyToWasmMemory(d):S=d,[this.sessionId,this.inputNames,this.outputNames,this.inputMetadata,this.outputMetadata]=await Mm(S,h),Xi()}async dispose(){return Dm(this.sessionId)}async run(d,h,S,O=[]){Zi();let E=O.map(Y=>{if(!(Y instanceof xu))throw new Error("LoRA adapter was not created by the WebAssembly backend.");return Y.adapterId}),U=[],N=[];Object.entries(d).forEach(Y=>{let ae=Y[0],ue=Y[1],xe=this.inputNames.indexOf(ae);if(xe===-1)throw new Error(`invalid input '${ae}'`);U.push(ue),N.push(xe)});let z=[],x=[];Object.entries(h).forEach(Y=>{let ae=Y[0],ue=Y[1],xe=this.outputNames.indexOf(ae);if(xe===-1)throw new Error(`invalid output '${ae}'`);z.push(ue),x.push(xe)});let q=U.map((Y,ae)=>Ko(Y,()=>`input "${this.inputNames[N[ae]]}"`)),W=z.map((Y,ae)=>Y?Ko(Y,()=>`output "${this.outputNames[x[ae]]}"`):null),ee=await Lm(this.sessionId,N,q,x,W,S,E),Q={};for(let Y=0;Y<ee.length;Y++)Q[this.outputNames[x[Y]]]=z[Y]??Nh(ee[Y]);return Xi(),Q}startProfiling(){}endProfiling(){Nm(this.sessionId)}}}),qm,Ay=nt(()=>{"use strict";qm=d=>{if(d!=null&&d.epContextDataRead)throw new Error('session option "epContextDataRead" is not supported by ONNX Runtime Web')}}),Gm={};ys(Gm,{OnnxruntimeWebAssemblyBackend:()=>Yo,initializeFlags:()=>Qo,wasmBackend:()=>Wm});var Qo,Yo,Wm,Cy=nt(()=>{"use strict";xa(),Fm(),$u(),Iy(),Ay(),Qo=()=>{(typeof Pt.wasm.initTimeout!="number"||Pt.wasm.initTimeout<0)&&(Pt.wasm.initTimeout=0);let d=Pt.wasm.simd;if(typeof d!="boolean"&&d!==void 0&&d!=="fixed"&&d!=="relaxed"&&(console.warn(`Property "env.wasm.simd" is set to unknown value "${d}". Reset it to \`false\` and ignore SIMD feature checking.`),Pt.wasm.simd=!1),typeof Pt.wasm.proxy!="boolean"&&(Pt.wasm.proxy=!1),typeof Pt.wasm.trace!="boolean"&&(Pt.wasm.trace=!1),typeof Pt.wasm.numThreads!="number"||!Number.isInteger(Pt.wasm.numThreads)||Pt.wasm.numThreads<=0)if(typeof self<"u"&&!self.crossOriginIsolated)Pt.wasm.numThreads=1;else{let h=typeof navigator>"u"?uy("node:os").cpus().length:navigator.hardwareConcurrency;Pt.wasm.numThreads=Math.min(4,Math.ceil((h||1)/2))}},Yo=class{async init(d){Qo(),await zm(),await Rm(d)}async createInferenceSessionHandler(d,h){qm(h);let S=new Vm;return await S.loadModel(d,h),S}async createLoraAdapterHandler(d){let h=new xu;return await h.loadAdapter(d),h}},Wm=new Yo});xa();xa();xa();var Oy="1.31.1",zy=mm;{let d=(Cy(),Zo(Gm)).wasmBackend;Wn("cpu",d,10),Wn("wasm",d,10)}Object.defineProperty(Pt.versions,"web",{value:Oy,enumerable:!0});const Py=Object.freeze(Object.defineProperty({__proto__:null,get InferenceSession(){return su},get LoraAdapter(){return ou},get TRACE(){return fs},get TRACE_EVENT_BEGIN(){return nn},get TRACE_EVENT_END(){return sn},get TRACE_FUNC_BEGIN(){return Zi},get TRACE_FUNC_END(){return Xi},get Tensor(){return ti},default:zy,get env(){return Pt},get registerBackend(){return Wn}},Symbol.toStringTag,{value:"Module"}));export{Dy as i,Py as o};
