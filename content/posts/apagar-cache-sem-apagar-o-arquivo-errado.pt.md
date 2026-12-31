---
title: 'Entre o "confirmar" e o apagar: como não remover o arquivo errado'
description: >-
  A lista que você aprovou descreve o disco de alguns segundos atrás. No
  Inodune, cada arquivo é retirado do caminho e conferido antes de ser
  apagado, e volta para o lugar se não for o mesmo.
author: Caio Barbieri
category: Linux
tags:
  - Linux
  - Rust
  - Sistema de arquivos
  - Segurança
date: '2027-01-21'
published: true
coverImage: /images/posts/apagar-arquivo-certo/capa.webp
---
Um programa de limpeza mostra uma lista de caches. Você lê, confere e clica em confirmar. Ele apaga os caminhos da lista.

Entre a leitura do disco e o clique, passaram alguns segundos ou alguns minutos. Nesse tempo, um editor salvou um arquivo, um build recriou uma pasta, um script trocou um nome por outro. O caminho é o mesmo. O arquivo que está nele pode não ser.

Você aprovou um arquivo, e o programa apagou um nome.

O [Inodune](https://github.com/caiolombello/inodune) é meu app para Linux que encontra caches de desenvolvimento e remove o que você confirmar. Achar os caches é metade do trabalho. A outra metade é lidar com essa distância entre o que foi aprovado e o que está no disco na hora de apagar.

O app foi escrito com a ajuda de um assistente de IA.

## O nome não é o arquivo

No Linux, um nome é uma entrada em uma pasta que aponta para um arquivo. O arquivo tem uma identidade própria no disco, formada pelo dispositivo e pelo número do *inode*. Trocar o arquivo por trás de um nome é rotina: muitos editores salvam escrevendo um arquivo novo e pondo no lugar do antigo.

A forma óbvia de se proteger é conferir antes de apagar:

```text
1. o arquivo neste caminho é o que foi aprovado?   sim
2. apaga o caminho
```

Falta o que acontece entre o passo 1 e o 2. O intervalo é curto, mas existe, e o passo 2 obedece ao nome. O problema é antigo e tem sigla, [TOCTOU](https://cwe.mitre.org/data/definitions/367.html): a condição foi conferida em um momento e usada em outro.

Manter o arquivo aberto não resolve sozinho. Com ele aberto, eu sei exatamente qual arquivo conferi. Só que a chamada do Linux que apaga, a [`unlink`](https://man7.org/linux/man-pages/man2/unlink.2.html), recebe um nome. Não existe uma versão que diga "apague este nome, mas só se ele ainda for aquele arquivo".

## A aprovação vale pouco, de propósito

A primeira defesa é diminuir o que uma confirmação autoriza. No Inodune, confirmar aprova um **plano**, e não uma pasta:

- **Lista fechada.** O plano tem cada arquivo, com inode, tamanho, dono, permissões e datas. Um arquivo novo que aparecer na pasta não faz parte dele e fica onde está.
- **Validade de dois minutos.** O prazo é conferido de novo depois do diálogo de confirmação. Se você foi buscar um café, o plano venceu.
- **Um uso.** Depois de executado ou recusado, ele não serve mais.
- **Só na memória do programa.** Dá para exportar o plano em JSON para ler. O arquivo exportado não autoriza nada.

A tela também não manda apagar caminhos. Ela envia o identificador do plano, e o núcleo em Rust é quem sabe o que há dentro dele.

## Primeiro tirar do caminho, depois conferir

Para o intervalo final, a solução foi inverter a ordem. Em vez de conferir e apagar, o programa muda o arquivo de lugar, confere o que veio e só então apaga.

| Passo | O que acontece |
| --- | --- |
| 1. Abrir | O arquivo aprovado é aberto, sem seguir links, e comparado com o plano |
| 2. Anotar | A intenção vai para um registro no disco |
| 3. Capturar | O nome é movido para uma área privada, com um nome aleatório |
| 4. Conferir | O que chegou à área é o arquivo aberto no passo 1? |
| 5. Decidir | Se for, Lixeira ou remoção. Se não for, volta para o lugar |

O ganho está no passo 3. Mover, dentro do mesmo disco, é uma operação só. Depois dela, o arquivo está em uma pasta que só o Inodune usa, e um editor salvando no caminho original já não mexe nele.

Se alguém trocou o arquivo antes da captura, o programa captura o arquivo errado. Isso é esperado. Ele descobre no passo 4, e nada foi apagado ainda.

## Devolver sem estragar

Devolver tem o seu próprio risco. Enquanto o arquivo estava na área privada, outro programa pode ter criado um novo no lugar. Pôr o antigo de volta apagaria o novo.

O Linux tem uma opção para isso na [`renameat2`](https://man7.org/linux/man-pages/man2/rename.2.html), `RENAME_NOREPLACE`: mova, a não ser que já exista algo no destino. O código da devolução cabe em uma condição:

```rust
if parent_stable(target, parent, parent_rel).is_ok()
    && fs::renameat_with(
        &stage.fd, captured, parent, name, RenameFlags::NOREPLACE,
    ).is_ok()
{
    // voltou para o lugar
} else {
    // fica guardado, e o relatório diz onde
}
```

Quando o lugar está ocupado, os dois arquivos sobrevivem. O novo fica na origem, e o antigo continua na área privada, com o endereço no relatório. É um resultado feio, e nenhum dado se perde.

## Falhar para o lado de não apagar

A mesma escolha aparece em outros pontos:

- **A Lixeira falhou?** O arquivo fica onde está. O programa não passa para a exclusão definitiva por conta própria.
- **O programa caiu no meio?** O registro tem a intenção e não tem o resultado. Isso é relatado como estado desconhecido, e não como sucesso.
- **Quanto espaço foi liberado?** O relatório mostra a variação medida no disco e não a atribui ao Inodune, porque outros programas também estavam gravando. E o que foi para a Lixeira continua ocupando espaço.

## Testar o segundo exato

Uma corrida é difícil de testar porque quase nunca acontece quando se quer. Rodar mil vezes e torcer não prova muita coisa.

O executor tem pontos de parada que só os testes usam. O teste espera o arquivo ser aberto, faz a troca naquele instante e deixa seguir:

```rust
|phase, path| {
    if matches!(phase, Phase::Pinned) && !swapped {
        fs::rename(path, &saved).unwrap();
        fs::write(path, b"replacement personal data").unwrap();
        swapped = true;
    }
}
```

No fim, ele exige três coisas: o relatório diz que a limpeza não foi completa, o arquivo novo está intacto na origem, e o antigo também está intacto no lugar para onde foi. Há versões para um link simbólico posto no lugar, para a pasta trocada depois da captura e para outro programa gravando na origem.

## Até onde isso vai

Esta parte eu não quero esconder no fim de um README:

- **Ainda existe um intervalo.** Entre a última conferência e a remoção dentro da área privada, sobra uma janela. Ela ficou longe dos programas comuns, e o Linux não oferece como fechá-la de vez.
- **Não protege de um programa malicioso no seu usuário.** Ele tem as mesmas permissões do Inodune e pode entrar na área privada. A proteção é contra acidentes e concorrência comum.
- **Só os caches reconhecidos.** Se o arquivo certo for apagado porque o formato foi mal reconhecido, a captura não ajuda. Por isso repositórios Git e formatos desconhecidos ficam de fora.

O [protocolo completo](https://github.com/caiolombello/inodune/blob/v0.1.14/docs/cleanup-protocol.md) está no repositório, com os limites. O projeto ainda pede uma revisão humana antes de uma versão estável.

## O que foi testado

Rodei para este post os testes do módulo de limpeza, na versão 0.1.14: 38 passaram e um, marcado como ignorado, não rodou. Eles usam pastas temporárias e incluem as trocas descritas acima. Não limpei nenhum cache real para escrever este texto.

## O que eu levaria para o próximo projeto

- **Perguntar o que a confirmação aprova.** Um caminho, um arquivo ou um conteúdo? Só um deles é o que a pessoa leu na tela.
- **Dar prazo à aprovação.** Uma lista de ontem não descreve o disco de hoje. O mesmo vale para um `terraform plan` guardado.
- **Mover antes de destruir.** O passo reversível vem primeiro, e a conferência fica entre os dois.
- **Planejar a devolução com o mesmo cuidado.** Desfazer também pode apagar o trabalho de alguém.
- **Pôr a troca dentro do teste.** Se a corrida importa, o teste precisa causá-la, e não esperar por ela.
