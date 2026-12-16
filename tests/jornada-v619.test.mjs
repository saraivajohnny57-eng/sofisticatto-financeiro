import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src=fs.readFileSync('jornada-v619.js');
const j=await import('data:text/javascript;base64,'+src.toString('base64'));
const [prod,com]=j.modelos(),m=j.modelos();
const cols=['Matrícula','Nome','Setor','Data','Entrada','Saída intervalo','Retorno','Saída'];
const linha=['001','Ana','Producao','01/12/2026',...prod.t];
test('modelos oficiais',()=>{
 for(const x of m){const c=j.calcular(x);assert.equal(c.total,504);assert.equal(c.semanal,2520);assert.equal(c.pausa,'01:06');assert.equal(c.entrada,x.t[0]);assert.equal(c.saida,x.t[3]);assert.equal(c.saldo,0);}
});
test('metas ajustáveis e aritmética em minutos',()=>{
 const c=j.calcular({...prod,meta:'40:00'});assert.equal(c.pausa,'01:30');assert.equal(c.saida,'16:36');assert.equal(c.entrada,'07:54');
 assert.equal(j.horas(504*22),'184:48');assert.equal(j.calcular({...com,meta:'42:02'}).resto,2);
 assert.equal(j.horas(-25,true),'-00:25');
});
test('pendência de marcações incompletas ou fora de ordem',()=>{
 for(const t of [['07:00','','13:00','17:00'],['09:00','08:00'],['09:00','25:00'],['13:00','13:00']])assert.equal(j.soma(t),null);
 assert.throws(()=>j.calcular({...prod,dias:[]}));
});
test('mudança de vigência preserva jornada antiga',()=>{
 const a=[...m,{...prod,inicio:'2026-12-15',t:['07:30','12:00','13:30','17:00']}],p={setor:prod.nome,ponto:{}};
 assert.equal(j.apurar(a,p,'2026-12-14').previsto,504);assert.equal(j.apurar(a,p,'2026-12-15').previsto,480);
 assert.equal(j.apurar(a,p,'2026-12-20').previsto,0);
});
test('importação, preservação do original e saldo semanal',()=>{
 const rows=[cols,...['07','08','09','10','11'].map((d,i)=>[...linha.slice(0,3),d+'/12/2026',i===1?'07:40':'07:30','12:00','13:06',i===2?'17:30':'17:00'])];
 const prev=j.importar(rows,[],m,'');assert.ok(prev.every(x=>!x.motivo));
 const [p]=j.aplicar(prev,[]);assert.equal(p.id,'001');assert.equal(p.setor,'Produção');
 const r=j.resumir(Object.keys(p.ponto).map(d=>j.apurar(m,p,d)));assert.equal(r.saldo,20);assert.equal(r.feito,2540);
 p.ponto['2026-12-07'].t[0]='07:31';assert.equal(p.ponto['2026-12-07'].original[0],'07:30');
 assert.ok(j.importar(rows,[p],m,'').every(x=>x.motivo));
});
test('bloqueia duplicatas, data inválida e matrícula conflitante',()=>{
 assert.deepEqual(j.aplicar(j.importar([cols,linha,linha],[],m,''),[]),[]);
 assert.ok(j.importar([cols,[...linha.slice(0,3),'31/02/2026',...prod.t]],[],m,'')[0].motivo);
 assert.ok(j.importar([cols,linha],[{id:'001',nome:'Maria',setor:prod.nome,ponto:{}}],m,'')[0].motivo);
});
test('feriado, falta explícita e registro ausente recebem tratamento distinto',()=>{
 const dia='2026-12-07';const diaCom=tipo=>j.apurar(m,{setor:prod.nome,ponto:{[dia]:{tipo}}},dia);
 assert.equal(diaCom('Feriado').previsto,0);assert.equal(diaCom('Falta').saldo,-504);assert.equal(diaCom('').saldo,null);
});
test('cópia criptografada restaura somente com a senha local',async()=>{
 const info={lista:m,pessoas:j.aplicar(j.importar([cols,linha],[],m,''),[]),hist:[]};
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const text=await j.selar(info,await j.chave('exemplo-619',salt),salt);
 assert.ok(!text.includes('Ana'));assert.deepEqual((await j.lerPacote(text,'exemplo-619')).info,info);await assert.rejects(j.lerPacote(text,'outra-senha'));
});
test('comunicado A4 recebe horários da vigência e pagina a cada dois modelos',async()=>{
 const strings=[];let paginas=1;
 class Fake{addPage(){paginas++}text(t){strings.push(t)}getTextWidth(){return 10}}
 for(const k of ['setFillColor','triangle','addImage','setFont','setFontSize','setTextColor','roundedRect','rect','setDrawColor','line'])Fake.prototype[k]=()=>{};
 await j.comunicado([...m,{...prod,t:['07:30','12:00','13:30','17:00']}],'2026-12-16',Fake,'logo');
 assert.equal(paginas,2);assert.ok(strings.includes('12:00 às 13:30'));assert.ok(strings.some(t=>t.includes('40:00 por semana')));
});
test('acesso e carregamento sob demanda',()=>{
 const s=fs.readFileSync('financeiro.js','utf8'),h=fs.readFileSync('index.html','utf8');
 const f=s.match(/function podeJornada619\(\)\{[^}]*\}/)[0];
 for(const tipo of ['financeiro','admin','cobranca','banco','entregador','vendedora_rastreio'])assert.equal(Function('usuarioLogado',f+';return podeJornada619()')({tipo}),['financeiro','admin','cobranca','banco'].includes(tipo));
 assert.ok(s.includes('"produtosFaltas","jornada"].includes(secao)'));assert.match(h,/id="btnJornada"/);assert.ok(s.includes("import('./jornada-v619.js?v=622')"));
});
test('inicialização e navegação nas sete abas sem consulta externa',async()=>{
 globalThis.localStorage={getItem:()=>null};
 globalThis.window={addEventListener:()=>{}};
 const r={};
 const dom=Object.assign(new EventTarget(),{querySelector:s=>r[s]??={value:({'#grupo':'Produção','#mes':'2026-12','#meta':'42:00','#h0':'07:30','#h1':'12:00','#h2':'13:06','#h3':'17:00'})[s]||''},querySelectorAll:()=>[1,2,3,4,5].map(value=>({value}))});
 function disparar(tipo,alvo){
  const ev=new Event(tipo,{bubbles:true,composed:true});
  Object.defineProperty(ev,'target',{value:{dataset:{},closest:()=>null,...alvo}});
  dom.dispatchEvent(ev);
 }
 const host={dataset:{},attachShadow:()=>dom};
 j.abrir(host,'teste');
 assert.match(r['#totais'].innerHTML,/42:00/);
 assert.match(r['#totais'].innerHTML,/193:12/);
 dom.querySelector('#h3').value='17:10';
 disparar('input',{id:'h3'});
 assert.match(r['#totais'].innerHTML,/08:34/);
 assert.match(r['#totais'].innerHTML,/42:50/);
 dom.querySelector('#meta').value='42:10';
 disparar('input',{id:'meta'});
 assert.match(r['#totais'].innerHTML,/\+00:40/);
 assert.match(r['#sug'].innerHTML,/17:02/);
 dom.querySelector('#grupo').value='Comercial';
 disparar('change',{id:'grupo',value:'Comercial'});
 assert.match(r.main.innerHTML,/17:30/);
 dom.querySelector('#h3').value='17:25';disparar('input',{id:'h3'});
 for(const [i,titulo] of ['Simular horários','Comece por um funcionário','Importar folha de ponto','Funcionários','Comunicado de horários','Resumo por funcionário','Simulador de Jornada'].entries()){
  disparar('click',{closest:()=>({dataset:{a:'tab'+i}})});
  await new Promise(setImmediate);
  assert.ok(r.main.innerHTML.includes(titulo),titulo);
 }

 assert.doesNotMatch(r.main.innerHTML,/Registrar mudança|Criar modelo/);
 disparar('input',{dataset:{linha:'0',hora:'3'},value:'17:40'});
 assert.match(r['#simTotais'].innerHTML,/42:10/);
 disparar('click',{closest:()=>({dataset:{a:'simCopiar'}})});
 assert.match(r['#simTotais'].innerHTML,/42:50/);
 disparar('click',{closest:()=>({dataset:{a:'simReset'}})});
 assert.match(r['#simTotais'].innerHTML,/42:00/);
 disparar('click',{closest:()=>({dataset:{a:'tab0'}})});
 assert.match(r.main.innerHTML,/17:25/);
});
test('simulação independente, saldo sobre a meta e comparação com o modelo',()=>{
 const base=structuredClone(prod),s=j.novaSimulacao(base,'2026-12-16');
 s.dias.forEach(x=>x.t[3]='17:10');s.meta='42:10';
 const r=j.projetarJornada(base,s);
 assert.deepEqual(base,prod);assert.equal(r.diasMes,23);assert.equal(r.saldo,40);
 assert.equal(r.semana-r.atual,50);assert.equal(r.mes-r.mesAtual,230);
 assert.equal(j.horas(r.mes),'197:02');
});
test('sábado sem pausa, folgas e horários inválidos',()=>{
 const s=j.novaSimulacao(prod,'2026-12-16');
 s.dias[5].ativo=true;s.dias[5].t=['08:00','','','12:00'];
 assert.equal(j.projetarJornada(prod,s).semana,46*60);
 s.dias[5].t[1]='10:00';assert.throws(()=>j.projetarJornada(prod,s));
 s.dias.forEach(x=>x.ativo=false);assert.throws(()=>j.projetarJornada(prod,s));
});
