---
title: 'Restaurar não é desfazer: o que volta e o que não pode voltar'
description: >-
  O Orla muda nove partes do KDE com um comando e promete voltar atrás. A
  primeira versão da volta devolvia a lista inteira da bandeja e apagava o que
  a pessoa tinha mudado depois.
author: Caio Barbieri
category: Linux
tags:
  - Linux
  - KDE
  - Python
  - Configuração
date: '2027-02-11'
published: true
coverImage: /images/posts/restaurar-desfazer/capa.webp
---
Na segunda, você roda um comando que muda a aparência do seu desktop. Na quarta, põe um ícone novo na bandeja do sistema. Na sexta, decide voltar ao visual antigo.

O ícone de quarta deve continuar lá?

Para mim, sim. Ele não tem nada a ver com o comando. Só que a forma mais simples de voltar atrás, guardar uma cópia antes e devolver a cópia depois, apaga o ícone. O programa restaurou o estado de segunda. Ninguém pediu isso.

O [Orla](https://github.com/caiolombello/orla-desktop) é meu projeto de dock e barra para o KDE Plasma. Ele tem um script opcional que aproxima a sessão do macOS em um passo, e outro comando para voltar. O problema acima estava nesse segundo comando, na versão 0.3.0. O exemplo da semana é inventado; o comportamento é real, e um teste o reproduz.

O projeto é escrito com a ajuda de um assistente de IA.

## Um comando, nove mudanças

O script tem três verbos:

```bash
python3 scripts/macos_look.py apply
python3 scripts/macos_look.py status
python3 scripts/macos_look.py restore
```

O `apply` mexe em nove partes: tema, decoração das janelas, Alt+Tab, efeito de minimizar, cantos da tela, busca, relógio, notificações e bandeja. Elas ficam em arquivos diferentes, e algumas só mudam por dentro do Plasma em execução.

Quem experimenta um visual novo aceita o risco porque existe volta. Então a volta faz parte do que o comando promete, e merece o mesmo cuidado que a ida.

## Guardar também o que não existia

A primeira regra é anotar o valor antigo antes de mudar. O detalhe está nas chaves que a pessoa nunca configurou. Elas não aparecem no arquivo, e o KDE usa o padrão dele.

Se o programa salvar o padrão como se fosse uma escolha, a volta grava esse valor no arquivo. Hoje dá no mesmo. Se uma versão futura do KDE mudar o padrão, essa pessoa fica presa ao antigo sem ter escolhido nada.

Por isso o Orla lê o arquivo do próprio usuário e guarda `None` quando a chave não está lá. Na volta, `None` significa apagar:

```python
command += ["--file", name, "--group", group, "--key", key]
command += ["--delete"] if value is None else [value]
```

## Aplicar duas vezes

A segunda regra protege a cópia. Imagine rodar `apply` hoje e de novo na semana que vem. Se cada execução salvar o estado atual, a segunda guarda o visual do Orla como se fosse o original, e não sobra para onde voltar.

A proteção cabe em uma linha:

```python
# Keep the first saved state: applying twice must not forget the original.
saved = saved or {"previous": user_values()}
```

A cópia só é apagada depois da restauração. Até lá, a primeira vale.

O mesmo cuidado aparece quando o script ganha uma parte nova. A busca entrou depois, e quem já tinha aplicado o visual tinha uma cópia sem ela. Nesse caso, o `restore` não toca na configuração da busca, porque não sabe como ela era.

## Devolver só o que é seu

Agora o problema da abertura. A bandeja do Plasma guarda listas: itens presentes, ocultos, visíveis e conhecidos. Para trocar as notificações do KDE pelas do Orla, o script muda um item dentro delas.

A versão 0.3.0 salvava as quatro listas e, na volta, escrevia as quatro como eram. Um item trocado, quatro listas devolvidas.

A [correção](https://github.com/caiolombello/orla-desktop/pull/188) parte das listas de agora e mexe apenas no que o Orla trocou:

```python
original = previous[key]
items = [item for item in current[key] if item not in (KDE, ORLA)]
for index, item in enumerate(original):
    if item in (KDE, ORLA):
        items.insert(index, item)
```

A cópia antiga continua útil, com outro papel. Ela diz onde o item estava, e deixou de ser o texto a ser colado por cima.

| Situação na volta | Devolver a cópia | Devolver só a troca |
| --- | --- | --- |
| Nada mudou desde o `apply` | Volta ao original | Volta ao original |
| Um ícone novo foi adicionado | O ícone some | O ícone fica |
| Um item foi ocultado depois | Reaparece | Continua oculto |

A primeira linha explica por que isso passa despercebido. O teste natural é aplicar, restaurar e comparar, e nele as duas versões acertam. O teste que separa uma da outra põe uma mudança no meio.

## E se alguém mexer durante a volta?

Ler, calcular e escrever leva um instante, e nesse instante a pessoa pode alterar a bandeja. O script agora envia junto o que tinha lido. Dentro do Plasma, antes da primeira escrita, ele compara todas as bandejas com esse valor. Se uma mudou, nenhuma é alterada, e a mensagem pede para tentar de novo.

É a mesma ideia de quem atualiza um registro no banco com a condição "se ainda estiver na versão que eu li".

## A volta que falhou em silêncio

Havia um segundo defeito na 0.3.0. Se a bandeja não pudesse ser restaurada, o comando seguia adiante e terminava com sucesso. A pessoa lia que deu certo e continuava com metade do visual.

Agora ele restaura o que consegue, avisa quais partes ficaram pendentes, sai com código 1 e mantém a cópia delas. Sem a cópia, tentar de novo não teria de onde partir.

## O que ainda falta

A regra de devolver só o que é seu chegou à bandeja, mas não a tudo.

- **As chaves do KWin voltam sem perguntar.** Se você aplicar o visual e depois escolher outro estilo de Alt+Tab, o `restore` grava o antigo por cima. Conferi com o código atual, e é o que acontece. O caminho seria comparar com o valor que o Orla escreveu e, se for outro, deixar como está.
- **Relógio, decoração e tema ainda falham em silêncio.** O aviso de restauração incompleta cobre a bandeja e as notificações.
- **A correção é posterior à 0.3.0.** Quando escrevi este texto, em dezembro de 2026, ela estava no código principal e ainda não tinha saído em uma versão.

## O que foi testado

Rodei os testes das três partes no código atual: 9 do visual, 11 das notificações e 4 da bandeja, todos passando. Depois rodei o teste da mudança no meio contra a versão 0.3.0, e ele falhou como esperado: o item novo sumiu.

Eles usam pastas temporárias e ferramentas falsas no lugar das do KDE. Não apliquei nem restaurei o visual em uma sessão real para este post.

## O que eu levaria para o próximo projeto

- **Perguntar a quem pertence cada valor na volta.** Se o programa não escreveu, ele não tem o que restaurar.
- **Guardar a ausência.** "Não estava configurado" é diferente de "estava no padrão". Vale para um `values.yaml` também.
- **Proteger a primeira cópia.** A segunda execução é a que estraga o backup.
- **Testar com uma mudança no meio.** Ida e volta sem nada entre elas aprova até a versão errada.
- **Deixar a falha visível e a cópia guardada.** Uma volta incompleta precisa poder ser repetida.
