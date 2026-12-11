# V576 — Coordenação da distribuição DF-e
## Regra de operação
NT 2014.002, item 3.11.4: o mesmo CNPJ deve seguir a sequência de ultNSU retornada pelo Ambiente Nacional; após 137/fim da fila ou 656, respeitar o intervalo oficial. Não usar rejeições como descoberta periódica de NSU. O portal não tem uma API autorizada do C&S/Prestacon e não conhece seus horários/cursor. Uma janela declarada pelo operador não é garantia de exclusividade externa.
## Caminho recomendado
1. Escolher um coletor incremental principal com C&S e Prestacon. Não desligar emissão de NF-e, apenas coordenar a rotina de distribuição/manifestações com os responsáveis.
2. Se C&S/Prestacon coletarem, importar XMLs completos de entrada já baixados (até 20 por operação) no arquivo pontual, inclusive durante proteção. Importação mantém o NSU não associado, não declara lacunas recuperadas e não consulta SEFAZ. Verificação estrutural não substitui autenticidade/situação fiscal.
3. Para teste direto, combinar pausa dos demais coletores, respeitar ao menos uma hora desde a última rejeição/fim de fila/tentativa indevida em qualquer sistema, além do horário conservador local. Verificar configuração, conferir lacunas, sincronizar referência oficial se pendente, confirmar janela e fazer um único lote manual.
4. Retorno 656: parar, verificar configuração local, obter motivo oficial e combinar cursor/horário com responsáveis. Não repetir para descobrir NSU.
5. Não resetar cursor, alterar proteção, fabricar NSUs ou transmitir manifestações automaticamente. O contador local é apenas visual, não indica liberação externa.
## Fontes
- https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=P0U3lU1Fe40%3D
- https://help.cessistemas.com.br/artigo/FormEntradaMercadorias (Compras > Manifestação do destinatário; configuração no emissor fiscal).
- https://grupoprestacon.com.br/ (portal do cliente; API de compartilhamento não documentada publicamente).
