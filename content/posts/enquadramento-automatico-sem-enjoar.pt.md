---
title: 'A câmera que segue seu rosto sem deixar ninguém enjoado'
description: >-
  Achar o rosto é a parte pronta do enquadramento automático. A difícil é
  decidir quando mover, com que velocidade e o que fazer quando a detecção
  falha.
author: Caio Barbieri
category: Linux
tags:
  - Linux
  - Python
  - OpenCV
  - Vídeo
date: '2027-02-18'
published: true
coverImage: /images/posts/enquadramento/capa.webp
---
Você está em uma chamada e se inclina para pegar o café. A câmera com enquadramento automático precisa responder a isso. Se ela pular direto para a nova posição, quem assiste sente um tranco. Se tremer a cada leitura do detector, a imagem parece gravada em um barco.

O [Enquadra](https://github.com/caiolombello/enquadra) é meu controle de webcam para Linux. Ele nasceu porque a Logitech não oferece o aplicativo da Brio 500 para o sistema. Uma das funções é acompanhar o rosto com um recorte da imagem, tudo processado no próprio computador.

Encontrar o rosto já vem pronto: um modelo pequeno chamado [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet), usado pelo OpenCV, faz isso. O trabalho está em transformar respostas atrasadas e trêmulas em um movimento que ninguém percebe.

## Dois ritmos separados

O vídeo não pode esperar pelo detector. Se cada quadro depender de uma detecção, uma leitura lenta vira uma travada para todo mundo na reunião.

Por isso são dois ritmos. A detecção roda em uma thread própria, sobre uma cópia de 320 × 320 pixels, no máximo dez vezes por segundo. O vídeo segue no ritmo dele e usa a última resposta que existir.

Duas regras mantêm isso saudável:

- **Só o quadro mais recente espera na fila.** Se o detector atrasar, os antigos são descartados. Saber onde o rosto estava há dois segundos não ajuda.
- **Uma resposta vale por 0,35 segundo.** Depois disso o programa a trata como ausência de rosto, em vez de seguir uma posição velha.

## Mover uma fração do caminho

Com o alvo definido, o recorte anda uma parte da distância que falta a cada quadro. O movimento começa rápido e desacelera ao chegar, o que parece natural.

A versão ingênua usa uma fração fixa, como 10% por quadro. Ela funciona na sua máquina e muda de comportamento em outra, porque 60 quadros por segundo dão o dobro de passos de 30.

O Enquadra calcula a fração pelo tempo que passou:

```python
alpha = 1.0 - math.exp(-elapsed / 0.22)
center = current + (desired - current) * alpha
```

O `0.22` é uma constante em segundos: depois desse tempo, o recorte já andou cerca de 63% do caminho. Quadros mais espaçados dão passos maiores, e a trajetória é a mesma.

Rodei a função com um rosto sintético parado fora do centro e comparei com a fração fixa. A tabela mostra quanto do caminho foi percorrido em 0,4 segundo:

| Quadros por segundo | 10% por quadro | Pelo tempo |
| --- | --- | --- |
| 15 | 47% | 84% |
| 30 | 72% | 84% |
| 60 | 92% | 84% |

Isso importa mesmo com o vídeo ajustado para 30 quadros. Quando a máquina fica ocupada e perde alguns, a fração fixa deixa a câmera mais lenta justamente na hora ruim.

## Escolher uma pessoa e ficar com ela

Se alguém passa atrás de você, há dois rostos na imagem. Escolher sempre o maior parece razoável, até os dois terem quase o mesmo tamanho. O detector oscila um pouco a cada leitura, e o maior muda o tempo todo.

Simulei isso: dois rostos iguais, com um pequeno ruído nas medidas, por 100 leituras. A regra do maior trocou de pessoa 52 vezes. A regra do Enquadra não trocou nenhuma.

Ela compara cada rosto com o escolhido antes. Se um deles ainda se sobrepõe à posição anterior, continua sendo o alvo, a menos que outro tenha pelo menos 1,8 vez a área dele. Na simulação, um segundo rosto 1,7 vez maior não levou a câmera; um 1,9 vez maior levou.

A posição também é misturada: 65% da anterior e 35% da nova. Isso absorve parte do tremor antes mesmo do movimento suave.

É a lógica de um termostato. Ele liga em uma temperatura e desliga em outra, para não ficar alternando em torno de um número só.

## Quando o rosto some

Você virou para a janela, e o detector não acha ninguém. Voltar para o plano aberto na hora faria a imagem abrir e fechar a cada olhada para o lado.

O Enquadra segura o enquadramento por dois segundos. Se o rosto não voltar, ele retorna ao enquadramento manual com o mesmo movimento suave. Na simulação, o zoom ainda estava em 1,5 com 1,9 segundo sem rosto, caiu para 1,13 aos 2,3 segundos e estava praticamente em 1 aos 3.

Repare que "não achei um rosto" não vira "não há ninguém". Uma leitura vazia é pouca evidência para mexer na câmera.

## Até onde isso vai

A simulação também mostrou um defeito que eu não teria visto lendo o código por cima.

- **Uma falha basta para trocar de pessoa.** Com dois rostos na imagem, se o detector perder o escolhido em uma única leitura e ainda vir o outro, a câmera passa para o outro. Quando o primeiro volta, ela não retorna. A paciência de dois segundos vale para a imagem sem rosto nenhum, e não para o alvo que sumiu. Dar a ele a mesma tolerância é a correção que faz sentido.
- **Não há zona morta.** Um deslocamento mínimo do rosto ainda move o recorte, devagar. Ignorar mudanças pequenas deixaria a imagem mais parada.
- **O recorte custa resolução.** O zoom é digital e vai até 4 vezes. Quanto mais fechado, menos pixels sobram.
- **É uma versão alfa.** O projeto foi validado em um hardware só: a Brio 500, no Ubuntu 26.04.

## O que foi testado

Rodei os 10 testes de enquadramento do projeto, todos passando, e a simulação descrita acima, que chama as funções do próprio Enquadra. O código do enquadramento é o da [versão 0.1.0-alpha.1](https://github.com/caiolombello/enquadra/blob/v0.1.0-alpha.1/brio_control/framing.py).

Os rostos eram retângulos sintéticos. Não liguei a câmera nem medi a qualidade da detecção para este post, então os números falam do movimento e da escolha do alvo, e não de acerto em gente de verdade.

## O que eu levaria para o próximo projeto

- **Separar o ritmo de medir do ritmo de agir.** A parte lenta informa; a parte rápida não espera por ela.
- **Usar o tempo, não a contagem de passos.** Vale para animação, para nova tentativa de rede e para média móvel de métrica.
- **Dar prazo de validade à medida.** Um dado velho com cara de novo é pior que nenhum.
- **Exigir mais para trocar do que para ficar.** Dois limites acabam com a alternância que um só provoca.
- **Simular a falha de uma leitura.** O caso perfeito passa sempre. O defeito apareceu ao apagar um rosto por um instante.
