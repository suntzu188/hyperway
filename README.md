# Hyperway v0.3

Jogo infinito de direção em rodovia no **Deserto do Arizona**, desenvolvido em HTML5 Canvas, CSS e JavaScript puro — focado em **direção prazerosa e calma (~180 km/h)**, **imersão visual pseudo-3D realista**, **narrativa leve em estilo RPG** e **alta taxa de quadros no desktop e no celular**, sem nenhuma dependência externa e 100% compatível com `file://`.

## Novidades da versão 0.3

- **Introdução RPG com o Robô Ben**: antes da primeira viagem (e acessível a qualquer momento pelo botão `HISTÓRIA`), você conhece **Ben**, o simpático robô mecânico da Oficina Rota 66, que entrega a chave do seu clássico **Nomad '86** revisado para pegar a estrada.
- **Visual Realista no Deserto do Arizona**: transição natural por 4 momentos do dia — **Manhã no Deserto**, **Sol a Pino**, **Tarde Dourada** e **Pôr do Sol** — com mesas e buttes inspirados em Monument Valley em cache offscreen, nuvens sutis, cactos Saguaro, vegetação desértica, rochas avermelhadas, placas da **Rota 66 / Arizona / 110 km/h**, guardrails metálicos galvanizados e túneis escavados em cânion com iluminação quente de sódio.
- **10 Modelos de Veículos Realistas**: frota variada na rodovia, cada um com silhueta, proporção, cores, iluminação de freio e seta próprias:
  1. `sedan_compact` — Hatch/sedan compacto arredondado com limpador traseiro
  2. `sedan_classic` — Sedan clássico anos 80/90 com barra traseira larga e para-choque cromado
  3. `sedan_exec` — Sedan executivo baixo e largo com escapamento duplo
  4. `van_cargo` — Van comercial alta com portas traseiras duplas e brake-light superior
  5. `van_camper` — Van camper bicolor com bagageiro de teto e estepe traseiro
  6. `pickup_work` — Picape utilitária com caçamba aberta e santo-antônio metálico
  7. `pickup_4x4` — Picape 4x4 elevada com pneus largos, eixo aparente e barra de luz no teto
  8. `bus_city` — Ônibus urbano com faixa lateral, grade traseira do motor e luzes de teto
  9. `bus_coach` — Ônibus rodoviário alto com unidade de ar-condicionado no teto e vidro panorâmico
  10. `truck_semi` — Carreta metálica corrugada com faixa refletiva DOT, para-barros duplos e luzes de posição
- **Câmera em 1ª Pessoa no Capô (`C` / `CÂM`)**: alterne instantaneamente entre a visão em **3ª pessoa** (exibindo o clássico **Nomad '86** com pintura cobre-terracota, faixas creme, para-choque cromado e suspensão ativa) e a visão imersiva em **1ª pessoa sobre o capô**, com vincos em perspectiva, reflexo solar dinâmico, limpadores recolhidos e mais de 78% da tela livre para dirigir.
- **Física Calma & Prazerosa (~180 km/h)**: cruzeiro suave em torno de `155 km/h` e Overdrive/Turbo até `~182 km/h`, câmbio de 5 marchas, direção firme e previsível, vácuo (`VÁCUO`), setores a cada `1.0 km`, linha quadriculada de `RECORDE` e pontuação equilibrada.
- **Otimizado para Mobile & Desktop**: HUD leve sem `backdrop-filter`, zero alocações de gradiente por segmento ou veículo, cenários em cache offscreen e controles de toque automáticos em telas touch.

## Controles

| Ação | Teclas |
| --- | --- |
| Direção | `A` / `D` ou `←` / `→` |
| Acelerar | `W` ou `↑` |
| Frear | `S` ou `↓` |
| Turbo / Overdrive | `Shift` ou `Space` |
| Câmera (3ª pessoa / 1ª pessoa no capô) | `C` ou botão `CÂM` |
| Pausar | `P` ou `Esc` |
| Reiniciar rápido | `R` |
| Som (ligar/desligar) | `M` |

Em celulares e tablets, os botões de toque (`◀`, `▶`, `FREAR`, `TURBO`) e o botão `CÂM` aparecem automaticamente com aceleração automática suave.

## Como jogar

Não precisa instalar nada nem rodar build:
1. Abra o arquivo `index.html` diretamente no seu navegador moderno (Chrome, Edge, Firefox ou Safari).
2. Ou sirva a pasta com qualquer servidor estático / GitHub Pages.

## Estrutura do projeto

```text
hyperway/
├── index.html
├── README.md
├── css/
│   └── style.css      # Tema Arizona Road-Trip, HUD leve, diálogo RPG com Ben e responsivo
└── js/
    ├── config.js      # Física (~180 km/h), 10 arquétipos de veículos e 4 atmosferas do Arizona
    ├── audio.js       # Motor procedural, acústica de túnel, SFX e trilha de estrada
    ├── road.js        # Geração infinita da rodovia, túneis de cânion e cenários do deserto
    ├── traffic.js     # Tráfego inteligente com 10 modelos, frenagem, vácuo e ultrapassagens
    ├── renderer.js    # Engine pseudo-3D: Monument Valley, 10 veículos, Nomad '86 e câmera de capô
    └── game.js        # Loop principal, intro RPG com Ben, câmera 1ª/3ª, setores, controles e HUD
```
