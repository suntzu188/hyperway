# Hyperway v0.1

Jogo infinito de corrida em rodovia desenvolvido em HTML5 Canvas, CSS e JavaScript puro — focado em **jogabilidade fluida** e **gráficos arcade em pseudo-3D**, sem nenhuma dependência externa.

## Destaques da versão 0.1

- **Rodovia infinita procedural**: curvas suaves, curvas em S, aclives/declives e memória constante (ring buffer).
- **Ciclo visual dinâmico de atmosfera**: transição suave entre **Pôr do Sol**, **Crepúsculo**, **Meia-Noite** e **Amanhecer**, com céu degradê, sol/lua, estrelas cintilantes, montanhas em parallax e skyline urbano iluminado.
- **Tráfego inteligente**: carros sedan, coupés, SUVs e caminhões com IA justa (sempre mantém faixa de escape) e troca de faixa sinalizada com seta.
- **Jogabilidade de alto risco**: sistema de **Finos** (near-miss) com combo multiplicador até `x10`, recarga de **Nitro**, raspadas laterais com faíscas e colisão frontal.
- **Áudio procedural (Web Audio API)**: motor dinâmico conforme velocidade/marcha, turbina do nitro, efeito de fino crescente com o combo e impacto de colisão.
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

Também inclui botões de toque em dispositivos móveis.

## Como jogar

Não precisa instalar nada nem rodar build:
1. Abra o arquivo `index.html` diretamente no seu navegador moderno (Chrome, Edge, Firefox ou Brave).
2. Ou jogue pela URL do GitHub Pages (quando habilitada no repositório).

## Estrutura do projeto

```text
hyperway/
├── index.html
├── css/
│   └── style.css
└── js/
    ├── config.js      # Constantes, física, veículos e paletas de atmosfera
    ├── audio.js       # Sintetizador procedural Web Audio API
    ├── road.js        # Geração infinita da rodovia e cenários
    ├── traffic.js     # Tráfego, IA de faixas, colisões e finos
    ├── renderer.js    # Engine gráfica pseudo-3D em HTML5 Canvas
    └── game.js        # Loop principal, controles, estados e HUD
```
