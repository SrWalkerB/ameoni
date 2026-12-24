# AMEONI 雨鬼

## ▶ Jogar agora: [srwalkerb.github.io/ameoni](https://srwalkerb.github.io/ameoni/)

Grátis e direto no navegador, sem instalar nada. Precisa de um PC com placa de vídeo razoável, teclado e mouse.

[![Jogar AMEONI: o carro foge pela cidade em chamas](public/capa.jpg)](https://srwalkerb.github.io/ameoni/)

"Oni da chuva", em japonês. Fuga em alta velocidade num carro de rally retrofuturista, numa cidade neon sob chuva, caçado por um gorila-oni mecânico de 35 metros. Ele surge na sua frente, investe contra o carro, corre atrás de você e dá o bote a poucos metros. Também salta por cima, sobe em prédios para arremessar pedaços da laje, escala as fachadas, tomba torres inteiras na pista e arremessa carros e blocos de concreto.

## Como se ganha

Em **Fugir**, a corrida tem 8 km. No fim da avenida há uma comporta: passe antes que ela se feche e o colosso fica preso do outro lado. A barra no alto da tela mostra quanto falta e onde ele está. O melhor tempo fica salvo no navegador. **Corrida livre** não tem fim e vale a distância.

Tudo o que vai cair na pista é marcado antes: um laser sai dos olhos dele até o ponto do impacto, e ali sobe um anel de fogo que aperta até a batida. Sob uma torre que tomba, a faixa atingida aparece listrada no asfalto. Uma faixa sempre fica livre.

## Como se perde

A barra **Carro** tem quatro blocos. Toda batida tira um pouco: mureta, trânsito, escombros e, principalmente, os golpes dele. Alguns segundos sem bater recompõem o bloco atual, mas bloco perdido não volta. No último, o motor pega fogo. Quem quase para na frente dele é esmagado no golpe seguinte.

A dificuldade (Fácil, Normal, Difícil) fica em Opções, na aba Corrida, e muda o quanto cada batida tira do carro.

## Rodar

```bash
npm install
npm run dev       # abre em http://localhost:5173
npm run build     # versão final em dist/
npm run preview   # serve a versão final
```

## Controles

| Tecla | Ação |
| --- | --- |
| W / S ou setas | acelerar e frear |
| A / D ou setas | virar |
| Shift | nitro |
| Espaço | freio de mão |
| Mouse | girar a câmera livremente |
| Roda do mouse | aproximar e afastar |
| Clique do meio | centralizar a câmera |
| V | trocar a câmera (Perto, Longe, Alta, Capô) |
| C | olhar para trás |
| M | liga e desliga a música |
| Esc ou P | pausa |

Controle (gamepad) também funciona: analógico esquerdo ou cruzeta viram, gatilhos aceleram e freiam, A é o nitro, B o freio de mão, Y olha para trás. O direcional direito gira a câmera, pressioná-lo centraliza e Select troca de câmera.

A câmera nunca vira sozinha, com uma exceção: num salto de rampa ela mostra quem vem atrás. Esse plano para se você mexer no mouse e pode ser desligado em Opções.

## Ver as animações do gorila

Abra `animacoes.html` (também em Ver o colosso, no menu). A página mostra as 12 ações, com pausa, quadro a quadro, câmera lenta e câmera livre. `?acao=rugido` abre direto numa ação.

## Modelos

O carro, a cidade, o trânsito e os escombros saem de scripts do Blender em `tools/blender` e não usam texturas de imagem.

```bash
npm run models                                # refaz carro, cidade, trânsito e escombros
npm run models:oni                            # refaz o gorila a partir de tools/oni/malhas
bash tools/blender/build.sh car --preview     # só o carro, com imagens em tools/blender/preview
```

O carro tem 12 peças separadas. Rodas, braços, molas e amortecedores seguem o curso real da suspensão. Aerofólio e lâmina dianteira se soltam com as batidas.

O inimigo tem 17 peças, montadas em 50 partes móveis (cabeça, mandíbula, tronco, braços, juntas, dedos com três falanges, polegares, pernas). A junta do cotovelo e do punho é feita por script; as outras malhas foram geradas no Hi3D a partir de um conceito próprio e ficam em `tools/oni/malhas` (397 MB, fora do repositório por causa do tamanho). Os scripts em `tools/oni` cortam cada uma nas juntas, reduzem os polígonos e assam cor, relevo e metal nas texturas de `public/models/oni`.

O trânsito tem 6 tipos de veículo e os escombros têm peças próprias de laje, viga, fachada e asfalto.

## Sons

Os efeitos são gravações reais em domínio público (CC0), em `public/sons`. A lista de autores e a origem da música estão em `public/sons/CREDITOS.md`.

## Organização

- `src/sim`: regras e física. Não conhece tela, som nem teclado, e a mesma semente gera a mesma cidade. É a parte que poderá rodar num servidor quando vier o modo online.
- `src/render`: desenho com Three.js e shaders próprios.
- `src/jogo.ts`: junta tudo (luzes, efeitos, entrada, pausa).
- `src/camera.ts`: câmera do jogador. `src/opcoes.ts`: preferências salvas no navegador.
- `src/render/onianim.ts`: animação do corpo do gorila, em camadas somadas e com molas. `src/render/onibraco.ts`: poses dos braços e das mãos.
- `src/render/fogo.ts` e `src/render/raios.ts`: chamas dos incêndios e relâmpagos. Os desabamentos são decididos em `stepRuina` (`src/sim/world.ts`) e desenhados em `src/render/city.ts`.
- `src/render/alvos.ts`: marcas de onde algo vai cair, laser e refletores dos terraços.
- `src/menu.ts` e `src/style.css`: menu e telas. `src/animacoes.ts`: página das animações.

## Publicar

Cada envio para a `main` compila o jogo e publica no GitHub Pages (`.github/workflows/pages.yml`). Precisa de um PC com placa de vídeo razoável e WebGL2; não foi feito para celular. A primeira visita baixa cerca de 47 MB.

Os créditos ficam no menu e em `public/licencas.txt`. As malhas do gorila foram feitas com o Hitem3D (Created with Hitem3D).

Parâmetros de URL para teste: `?semente=11` fixa a cidade, `?auto` liga o piloto automático, `?escala=1` trava a resolução interna, `?meta=2000` muda o tamanho da fuga em metros.
