'use strict';
// V585: a imagem é usada somente para identificar margens brancas.
// O arquivo final conserva o conteúdo vetorial e todas as marcas oficiais.
function limitesTinta(rgba,w,h){
 let x0=w,y0=h,x1=-1,y1=-1;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4;
  if(rgba[i+3]===0||(rgba[i]===255&&rgba[i+1]===255&&rgba[i+2]===255))continue;
  x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
 }
 if(x1<0)throw Error('Página oficial sem marcas visíveis.');
 return {x0,y0,x1:x1+1,y1:y1+1};
}
function areaTermica(lim,scale,w,h){
 const margem=4;
 return {left:Math.max(0,lim.x0/scale-margem),bottom:Math.max(0,h-lim.y1/scale-margem),right:Math.min(w,lim.x1/scale+margem),top:Math.min(h,h-lim.y0/scale+margem)};
}
async function ajustarRotuloTerrestre(buffer){
 const {PDFDocument}=require('pdf-lib');
 const fonte=await PDFDocument.load(buffer),destino=await PDFDocument.create();
 if(fonte.getPageCount()!==1)throw Error('Formato inesperado: rótulo individual deve ter uma página.');
 const pg=fonte.getPage(0),{width:w,height:h}=pg.getSize(),media=pg.getMediaBox(),crop=pg.getCropBox();
 if(!(w>0&&h>0&&w<=1500&&h<=1500))throw Error('Dimensões inesperadas do rótulo oficial.');
 if(pg.getRotation().angle!==0||media.x!==0||media.y!==0||crop.x!==0||crop.y!==0||Math.abs(crop.width-w)>.01||Math.abs(crop.height-h)>.01)throw Error('Página com rotação ou recorte especial; utilize o PDF original.');
 const canvas=require('@napi-rs/canvas');
 for(const k of ['DOMMatrix','ImageData','Path2D'])if(!globalThis[k]&&canvas[k])globalThis[k]=canvas[k];
 class CanvasFactory{
  create(w,h){const c=canvas.createCanvas(w,h);return {canvas:c,context:c.getContext('2d')}}
  reset(o,w,h){o.canvas.width=w;o.canvas.height=h}
  destroy(o){o.canvas.width=0;o.canvas.height=0;o.canvas=null;o.context=null}
 }
 let task;
 try{
  const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const worker=await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  globalThis.pdfjsWorker={WorkerMessageHandler:worker.WorkerMessageHandler};
  const path=require('node:path'),root=path.dirname(require.resolve('pdfjs-dist/package.json'));
  task=pdfjs.getDocument({data:new Uint8Array(buffer),CanvasFactory,isEvalSupported:false,disableFontFace:true,useSystemFonts:false,stopAtErrors:true,standardFontDataUrl:path.join(root,'standard_fonts')+path.sep,cMapUrl:path.join(root,'cmaps')+path.sep,cMapPacked:true});
  const doc=await task.promise,p=await doc.getPage(1),scale=2;
  const v=p.getViewport({scale});
  if(Math.abs(v.width/scale-w)>.01||Math.abs(v.height/scale-h)>.01)throw Error('Dimensões divergentes entre os leitores PDF.');
  const cv=canvas.createCanvas(Math.ceil(v.width),Math.ceil(v.height)),ctx=cv.getContext('2d');
  await p.render({canvasContext:ctx,viewport:v,background:'rgb(255,255,255)'}).promise;
  const lim=limitesTinta(ctx.getImageData(0,0,cv.width,cv.height).data,cv.width,cv.height);
  const box=areaTermica(lim,scale,w,h);
  // Não cortar em coordenadas fixas. Qualquer tinta fora da área usual amplia a caixa.
  const mm=72/25.4,W=100*mm,H=150*mm,m=1*mm;
  const bw=box.right-box.left,bh=box.top-box.bottom;
  if(!(bw>0&&bh>0))throw Error('Área de conteúdo inválida.');
  const embedded=await destino.embedPage(pg,box);
  const out=destino.addPage([W,H]),f=Math.min((W-2*m)/bw,(H-2*m)/bh);
  out.drawPage(embedded,{x:(W-bw*f)/2,y:H-m-bh*f,width:bw*f,height:bh*f});
  return Buffer.from(await destino.save());
 }finally{if(task)await task.destroy();}
}
module.exports={limitesTinta,areaTermica,ajustarRotuloTerrestre};
