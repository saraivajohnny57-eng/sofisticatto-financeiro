'use strict';
const {spawnSync}=require('node:child_process');
const checks=[
  [
    "scripts/check-contas-pagar-ocr.cjs"
  ],
  [
    "--check",
    "financeiro.js"
  ],
  [
    "--test",
    "tests/financeiro-config-v558.test.js"
  ],
  [
    "scripts/preflight-financeiro-v558.cjs"
  ],
  [
    "--test",
    "tests/sefaz-recuperacao-v559.test.js"
  ],
  [
    "--test",
    "tests/sefaz-consumo-v560.test.js"
  ],
  [
    "--test",
    "tests/sefaz-coordenacao-v576.test.js"
  ],
  ["--check","coletas.js"],
  ["--check","lib/integracoes/criar-prepostagem-correios.js"],
  ["--check","lib/integracoes/documentos-correios.js"],
  ["--test","tests/correios-aereo-v577.test.js"],
  ["--test","tests/correios-aereo-v578.test.js"],
  ["--check","correios-preview-interno.js"],
  ["--test","tests/correios-preview-v579.test.js"],
  ["--test","tests/correios-diagnostico-v581.test.js"],
  ["--test","tests/correios-identidade-v582.test.js"],
  ["--test","tests/correios-declaracao-v583.test.js"],
  ["--test","tests/correios-terrestre-v584.test.js"],
  ["--test","tests/correios-itens-nfe-v580.test.js"],
  [
    "--check",
    "lib/integracoes/sefaz-pontual-v550.js"
  ],
  [
    "--check",
    "central-documentos.js"
  ],
  [
    "--test",
    "tests/central-documentos-v561.test.js"
  ],
  [
    "--test",
    "tests/seguranca-emissao-v562.test.js"
  ],
  [
    "--check",
    "lib/portal/auditoria-bancaria-v562.js"
  ],
  [
    "--check",
    "lib/portal/data.js"
  ],
  [
    "--check",
    "lib/portal/contas-pagar.js"
  ],
  [
    "--check",
    "api/banco-bb.js"
  ],
  [
    "--check",
    "api/banco-bradesco.js"
  ],
  [
    "--test",
    "tests/cobranca-emissao-v509.test.js"
  ]
];
for(const args of checks){
 console.log('BUILD CHECK: '+args.join(' '));
 const r=spawnSync(process.execPath,args,{stdio:'inherit'});
 if(r.error||r.status!==0){console.error('BUILD CHECK FAILED: '+args.join(' '));process.exit(r.status||1);}
}
console.log('BUILD CHECKS OK');
