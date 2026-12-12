# Roadmap do Produto — Trama

Roadmap estratégico pós-MVP, organizado por módulos e ordem de prioridade.

## 1. Biblioteca de Referências e Captura de Fontes
- **Importação automática por identificador:** buscar metadados completos via DOI (Crossref / OpenAlex / DataCite), ISBN (OpenLibrary / Google Books), arXiv ID e URL (OpenGraph / Dublin Core).
- **Importação e exportação em lote:** `.bib` (BibTeX), `.ris` e `CSL-JSON` para migração direta de Zotero, Mendeley ou JabRef.
- **Detecção de duplicatas:** alertar ao cadastrar referência com mesmo DOI, ISBN ou título semelhante, permitindo mesclar sem perder fichas vinculadas.
- **Gestão de PDFs locais (Desktop / Tauri):** vincular `.pdf` a cada referência com caminho relativo ou cópia na pasta do projeto.
- **Status de leitura e triagem:** `A ler`, `Em leitura`, `Fichado`, `Citado no artigo` e relevância (1 a 5 estrelas) para revisões sistemáticas.

## 2. Leitor Integrado e Fichamento Atômico
- **Leitor de PDF lado a lado com o fichamento:** selecionar trecho no PDF e criar `citacao_direta` ou `parafrase` já preenchida com texto e página exata.
- **Deep Link de página:** clicar em uma ficha abre o PDF vinculado na página exata.
- **Novos tipos de ficha:** além de `citacao_direta`, `parafrase` e `nota_analitica`, suportar `metodologia`, `resultado_empirico` e `contra_argumento`.
- **Relações explícitas entre fichas:** ligar duas fichas com tipos semânticos (`corrobora`, `contradiz`, `aprofundamento`, `exemplifica`, `antecede`).
- **Templates de fichamento:** modelos para artigo empírico (Problema, Método, Amostra, Achados, Limitações) e teórico (Tese Central, Conceitos-Chave).

## 3. Ecossistema Obsidian & Anti-Lock-in
- **Sincronização bidirecional / pasta espelho (Tauri):** escolher pasta do vault do Obsidian para importar novidades e exportar fichas/rascunhos em Markdown puro com frontmatter YAML e `[[wikilinks]]`.
- **Assistente de triagem na importação:** pré-visualizar as notas antes de importar, filtrar por pasta/tag, mapear propriedades YAML e ignorar notas diárias/pessoais.
- **Preservação de `[[wikilinks]]` e `#tags`:** converter links internos em conexões reais no grafo e manter compatibilidade na volta.
- **Snapshots automáticos de backup:** cópias locais versionadas em `.json` + `.bib` + `.md` antes de grandes importações ou reestruturações.

## 4. Grafo de Conhecimento Acionável
- **Filtros combinados:** por tipo de nó, status de uso (já citado vs. não utilizado) e tipo de relação (concordância vs. divergência).
- **Modo "Esqueleto de Seção" a partir do grafo:** selecionar fichas conectadas e enviar para nova seção ou gerar roteiro ordenado de parágrafos.
- **Detector avançado de lacunas (`findResearchGaps`):**
  - Conceitos com muitas fichas sem incorporação ao texto.
  - Seções apoiadas em uma única referência (risco de viés bibliográfico).
  - Citações diretas sem página ou sem paráfrase/análise própria.
  - Referências antigas sem nenhuma ficha vinculada.
- **Clusters visuais:** colorir nós por seção, corrente teórica ou ano de publicação.

## 5. Editor Estruturado por Seções e Normas Acadêmicas
- **Motor CSL (`citeproc-js`):** suporte nativo a ABNT (NBR 6023 / NBR 10520), APA 7, Vancouver, IEEE e Chicago.
- **Citação narrativa vs. parentética:** `Segundo Silva (2023, p. 45)` vs. `(SILVA, 2023, p. 45)`, além de `apud` e `et al.`.
- **Painel lateral "Fichas da Seção":** indicador visual das fichas já inseridas no texto vs. pendentes de redação.
- **Modo Foco / Máquina de Escrever:** ocultar barras laterais, mantendo texto, contador de palavras/caracteres e atalho `@`.
- **Modelos por tipo de trabalho:** Artigo Científico (IMRaD), TCC/Monografia, Projeto de Pesquisa, Dissertação/Tese e Revisão Sistemática.
- **Histórico local por seção:** salvar revisões para comparar ou restaurar parágrafos.

## 6. Exportação Acadêmica e Publicação
- **`.docx` pronto para entrega:** margens, espaçamento, recuo de citação direta longa (+3 linhas ABNT), notas de rodapé e referências formatadas.
- **LaTeX (`.tex` + `.bib`):** para submissões em exatas, computação e engenharia.
- **Pacote de submissão (`.zip`):** manuscrito (`.docx` + `.md`), bibliografia (`.bib`) e caderno de fichamentos por seção.

## 7. Recursos Desktop (Tauri) e Futuro Mobile
- **Múltiplos projetos / workspaces:** SQLite/JSON dedicado por artigo, disciplina ou capítulo.
- **Atalho global de captura rápida (Desktop):** salvar citação ou link direto na caixa de entrada sem sair do navegador/leitor.
- **Paleta de comandos (`Cmd/Ctrl + K`):** navegação e ações rápidas via teclado.
- **Companheiro Mobile (futuro):** leitura offline, captura rápida e revisão via pasta sincronizada (iCloud, Drive, Syncthing ou Git).

## 8. Apoio Inteligente Responsável (Plugável)
- **Verificador de coerência e citação:** checar afirmações sem ficha, excesso de citações diretas seguidas e referências órfãs.
- **Sugestor de conexões entre fichas:** sugerir fichas antigas do acervo (inclusive do Obsidian) que dialogam com uma nova ficha.
- **BYOK ou Ollama local:** uso opcional de chave própria ou modelo local offline para preservar sigilo de pesquisa inédita.

---

## Ordem Sugerida de Implementação (Pós-MVP)
1. **Fase 2 (Rigor Acadêmico):** Motor CSL (`citeproc-js` para ABNT/APA) + importação por DOI/BibTeX + exportação `.docx` formatada.
2. **Fase 3 (Fluxo de Leitura e Obsidian):** Assistente de triagem para o vault do Obsidian + leitor de PDF lado a lado com captura de página.
3. **Fase 4 (Grafo Estratégico):** Relações semânticas entre fichas (`corrobora`/`contradiz`), conversão de seleção do grafo em esboço de seção e painel de lacunas avançado.
4. **Fase 5 (Polimento Desktop e Produtividade):** Multi-projetos em SQLite via Tauri, paleta de comandos (`Ctrl/Cmd + K`) e histórico de versões por seção.
