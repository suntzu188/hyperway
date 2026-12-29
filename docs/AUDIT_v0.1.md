# Auditoria Técnica e Visual — Hyperway v0.1

Análise crítica realizada por dois agentes revisores independentes (**Gameplay & Physics Reviewer** e **Graphics & UI/UX Reviewer**) sobre a primeira versão jogável (`v0.1`) para guiar a evolução do projeto na atualização `v0.2`.

---

## Notas da v0.1

| Área | Nota | Diagnóstico |
| --- | --- | --- |
| Gameplay & Física | **4.5 / 10** | Bugs de escala, exploit de acostamento, desync de colisão e queda brusca no Nitro. |
| Engine Gráfica & Projeção | **5.0 / 10** | Fluida no básico, mas com falhas de aspect ratio, desalinhamento do jogador, oclusão e parallax. |
| Performance | **4.5 / 10** | `backdrop-filter` no HUD animado, dezenas de gradients por frame, `ctx.clip()` excessivo e reflow no DOM. |
| Visual & Direção de Arte | **5.5 / 10** | Paleta synthwave agradável, mas asfalto chapado, iluminação desconectada e props genéricos. |
| UI/UX | **6.5 / 10** | Limpa e legível, porém com popups na linha do horizonte, falta de acentuação e controles mobile incompletos. |
| **Geral v0.1** | **5.2 / 10** | Boa prova de conceito jogável, com grande margem de evolução. |

---

## Problemas Críticos Identificados

### Gameplay, Física e IA
1. **Escala de distância quebrada em 10,8×**: `UNITS_PER_KMH = 30` com `UNITS_PER_METER = 10` fazia o carro avançar a 2.808 km/h reais, esgotando a curva de dificuldade em ~15s e trocando o ciclo de atmosfera a cada ~2,8s.
2. **Exploit de invencibilidade no acostamento**: `MAX_PLAYER_X = 1.32` permitia dirigir fora do alcance de qualquer tráfego enquanto o Nitro superava `OFFROAD_DECEL`.
3. **Desync entre hitbox e renderização**: tráfego desenhado 2× mais largo que a colisão (`* 2` sobrando); carro do jogador com deslocamento X reduzido a 30% da projeção real e ignorando mudança de FOV no Nitro; player sempre desenhado por último (atrás de carros já ultrapassados entre câmera e player).
4. **Nitro com queda seca e flicker**: clamp instantâneo de 355 → 260 km/h em 1 frame (`COAST_DECEL` inutilizado) e oscilação de 30Hz ao esvaziar sem histerese.
5. **IA de tráfego e Ring Buffer**: carros congelavam no meio de duas faixas quando `distAhead <= 2800`; carros rápidos atravessavam caminhões; `isLaneFree` ignorava `targetLane` de outros veículos; fallback `|| this.segments[0]` podia teleportar carros distantes; `y *= 0.92` criava degrau brusco na elevação.
6. **Input, Pause e Áudio**: ausência de handlers `blur`/`visibilitychange` (teclas travadas e motor roncando em segundo plano), `e.repeat` não tratado, conflito entre `Shift` e `Space`, `this.time`/partículas continuavam rodando no Pause, marchas do áudio dessincronizadas do HUD, ausência de `DynamicsCompressorNode` e falta de botão de acelerar no touch.

### Gráficos, Projeção e Performance
1. **Aspect ratio distorcido**: projeção multiplicava X por `halfW` e Y por `halfH` com a mesma escala, esticando em ultrawide e esmagando em mobile portrait.
2. **Oclusão em lombadas (pop-in)**: segmentos atrás de cristas eram descartados do array `visible`, fazendo caminhões e pórticos sumirem e reaparecerem secos.
3. **Parallax sem `dt`**: cenário corria 2.4×–4× mais rápido em monitores 144Hz/240Hz e continuava deslizando pausado.
4. **Artefatos visuais**: props e carros sem fog, horizonte fixo que não acompanha inclinação, scanlines do sol vazando no halo, ghosting nas bordas durante camera shake e speed lines girando em torno da tela.
5. **Gargalos de performance**: `backdrop-filter: blur()` em 6+ elementos do HUD sobre canvas animado, ~70 `createRadialGradient`/frame em postes, `ctx.clip()` em segmentos sem oclusão, alocações excessivas por frame e forced synchronous reflow (`offsetWidth`) em popups de combo.

---

## Plano de Evolução Consolidado para v0.2

1. **Fundações, Física e Performance**: corrigir todos os bugs críticos acima, unificar projeção/hitbox 1:1, otimizar render com cache offscreen e remover gargalos de GPU/DOM.
2. **Salto Gráfico**: guard-rails físicos, poças de luz dos postes e reflexos no asfalto à noite, fog em carros/props, horizonte dinâmico com pitch/roll de câmera, perspectiva 3/4 no carro do jogador, partículas em *world space* com blend `lighter`, hit-stop + câmera lenta no crash, props e carros aprimorados, conta-giros/RPM, ícones SVG e acentuação PT-BR.
3. **Profundidade Arcade**: vácuo (*slipstream*) atrás de veículos carregando Nitro, faixas de alto risco com bônus, curvas com peso real e fumaça de pneu, túneis iluminados, chuva leve à noite, trilha synthwave procedural leve sincronizada com velocidade/overdrive, setores/checkpoints e linha de recorde na pista.
