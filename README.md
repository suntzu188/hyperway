# Hyperway v0.2

Jogo infinito de corrida em rodovia desenvolvido em HTML5 Canvas, CSS e JavaScript puro — focado em **jogabilidade arcade fluida**, **imersão visual pseudo-3D** e **alta taxa de quadros**, sem nenhuma dependência externa e 100% compatível com `file://`.

> Confira o relatório técnico de auditoria da v0.1 em [`docs/AUDIT_v0.1.md`](docs/AUDIT_v0.1.md).

## Novidades da versão 0.2

- **Vácuo / Slipstream (`VÁCUO`)**: pegar vácuo atrás de veículos em alta velocidade (`> 130 km/h`) gera linhas translúcidas de fluxo de ar, impulsiona a aceleração (`+15%`), recarrega o Nitro rapidamente (`+14/s`) e exibe a tag `VÁCUO` no HUD.
- **Túneis Rodoviários**: trechos periódicos de túnel abobadado com paredes laterais, teto, faixas de LED ciano/âmbar a cada 4 segmentos, reflexo ampliado no asfalto e mudança acústica ressonante no som do motor.
- **Chuva Dinâmica na Meia-Noite**: gotas diagonais em lote único (`ctx.stroke`) que surgem suavemente durante a atmosfera `MEIA-NOITE`, ampliam o reflexo molhado das lanternas no asfalto e somem automaticamente dentro de túneis.
- **Setores & Linha de Recorde ao Vivo**: checkpoints a cada `1.0 km` (`SETOR 1`, `SETOR 2`, ...) com bônus de `+15% NITRO`, além de uma faixa dourada quadriculada **`RECORDE`** pintada exatamente na coordenada da sua melhor distância anterior.
- **Curvas com Peso & Feedback de Pneus**: força centrífuga escalada com o quadrado da velocidade, direção mais firme acima de `260 km/h`, fumaça de pneu e chiado sutil ao contornar curvas fortes em alta velocidade.
- **Trilha Synthwave Procedural**: loop leve em Web Audio API (baixo + arpejo + kick suave) que ganha energia no Nitro Overdrive, reduz suavemente no menu/pausa/game over e respeita a tecla `M`.
- **Visual & Câmera Aprimorados**: inclinação dinâmica da câmera em curvas (`±2.2°`), pitch de horizonte em aclives/declives, suspensão ativa do carro (agachamento no Nitro e elevação na frenagem), guardrails metálicos físicos, faixas de desgaste e reflexos de lanterna no asfalto, câmera lenta com hit-stop na colisão e barra de RPM de 14 LEDs sincronizada com as marchas.
- **Física & Performance 1:1**: hitbox e escala visual unificadas, IA de tráfego com frenagem real e luz de freio, HUD sem `backdrop-filter`, zero alocações de gradiente por segmento/carro e cache de dirty-checking no DOM.

## Destaques principais

- **Rodovia infinita procedural**: curvas suaves, curvas em S, aclives/declives, túneis e memória constante (ring buffer).
- **Ciclo visual dinâmico de atmosfera**: transição suave entre **Pôr do Sol**, **Crepúsculo**, **Meia-Noite** (com chuva) e **Amanhecer**, com céu degradê, sol/lua, estrelas em cache, montanhas em parallax e skyline urbano iluminado.
- **Tráfego inteligente**: sedans, coupés, SUVs e caminhões com IA justa (sempre mantém faixa livre), troca de faixa sinalizada com seta e frenagem dinâmica.
- **Jogabilidade de alto risco**: sistema de **Finos** (near-miss) com combo multiplicador até `x10`, **Vácuo**, recarga de **Nitro**, raspadas laterais com faíscas, colisão em guardrails e batida frontal cinematográfica.
- **Áudio procedural (Web Audio API)**: motor sincronizado com marchas, acústica de túnel, turbina do nitro, chiado de pneu, efeitos de fino/setor/recorde/colisão, trilha synthwave e compressor master.
- **Recordes locais**: pontuação e distância salvas automaticamente no navegador (`localStorage`).

## Controles

| Ação | Teclas |
| --- | --- |
| Direção | `A` / `D` ou `←` / `→` |
| Acelerar | `W` ou `↑` |
| Frear | `S` ou `↓` |
| Nitro | `Shift` ou `Space` |
| Pausar | `P` ou `Esc` |
| Reiniciar rápido | `R` |
| Som (ligar/desligar) | `M` |

Também inclui controles de toque automáticos em dispositivos móveis (com aceleração automática).

## Como jogar

Não precisa instalar nada nem rodar build:
1. Abra o arquivo `index.html` diretamente no seu navegador moderno (Chrome, Edge, Firefox ou Brave).
2. Ou sirva a pasta com qualquer servidor estático / GitHub Pages.

## Estrutura do projeto

```text
hyperway/
├── index.html
├── README.md
├── docs/
│   └── AUDIT_v0.1.md  # Auditoria técnica e roadmap que guiou a v0.2
├── css/
│   └── style.css      # HUD, barra de RPM, tags VÁCUO/OVERDRIVE, overlays e responsivo
└── js/
    ├── config.js      # Constantes, física, vácuo, veículos e paletas de atmosfera
    ├── audio.js       # Motor procedural, acústica de túnel, SFX e trilha synthwave
    ├── road.js        # Geração infinita da rodovia, túneis e cenários
    ├── traffic.js     # Tráfego, IA de faixas, frenagem, vácuo, colisões e finos
    ├── renderer.js    # Engine pseudo-3D: túneis, chuva, linha de recorde, reflexos e FX
    └── game.js        # Loop principal, setores, física, controles, estados e HUD
```
