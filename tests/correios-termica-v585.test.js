'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {limitesTinta,areaTermica,ajustarRotuloTerrestre}=require('../lib/integracoes/correios-termica-v585');
test('margens: inclui marcas em qualquer posição, inclusive fora da etiqueta usual',()=>{
 const w=20,h=30,rgba=new Uint8Array(w*h*4).fill(255);
 for(const [x,y] of [[2,3],[17,26],[10,12]])rgba[(y*w+x)*4]=0;
 const l=limitesTinta(rgba,w,h);assert.deepEqual(l,{x0:2,y0:3,x1:18,y1:27});
 assert.deepEqual(areaTermica(l,1,w,h),{left:0,bottom:0,right:20,top:30});
 assert.throws(()=>limitesTinta(new Uint8Array(16).fill(255),2,2));
});
test('PDF vetorial 100x150, preserva original e marca fora do recorte antigo',async()=>{
 const {PDFDocument,rgb}=require('pdf-lib');const doc=await PDFDocument.create(),p=doc.addPage([595,842]);
 p.drawRectangle({x:15,y:500,width:270,height:300,borderColor:rgb(0,0,0),borderWidth:1});
 p.drawRectangle({x:250,y:720,width:15,height:15,color:rgb(1,0,0)});
 p.drawRectangle({x:330,y:490,width:10,height:10,color:rgb(0,0,0)});
 const original=Buffer.from(await doc.save()),before=Buffer.from(original),out=await ajustarRotuloTerrestre(original);
 assert.deepEqual(original,before);const pdf=await PDFDocument.load(out),page=pdf.getPage(0);
 assert.ok(Math.abs(page.getWidth()-100*72/25.4)<.01);assert.ok(Math.abs(page.getHeight()-150*72/25.4)<.01);assert.equal(pdf.getPageCount(),1);
 const js=await import('pdfjs-dist/legacy/build/pdf.mjs'),canvas=require('@napi-rs/canvas');const task=js.getDocument({data:new Uint8Array(out),isEvalSupported:false,stopAtErrors:true});
 try{const q=await (await task.promise).getPage(1),v=q.getViewport({scale:2}),cv=canvas.createCanvas(Math.ceil(v.width),Math.ceil(v.height)),ctx=cv.getContext('2d');await q.render({canvasContext:ctx,viewport:v,background:'rgb(255,255,255)'}).promise;const px=ctx.getImageData(0,0,cv.width,cv.height).data;let red=0,late=0;for(let y=0;y<cv.height;y++)for(let x=0;x<cv.width;x++){const i=(y*cv.width+x)*4;if(px[i]>180&&px[i+1]<80&&px[i+2]<80)red++;if(x>cv.width*.9&&px[i]<50&&px[i+1]<50&&px[i+2]<50)late++;}assert.ok(red>20);assert.ok(late>20);}finally{await task.destroy()}
});
