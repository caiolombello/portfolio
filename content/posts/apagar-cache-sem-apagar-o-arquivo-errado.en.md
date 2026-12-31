---
title: 'Between "confirm" and delete: how not to remove the wrong file'
description: >-
  The list you approved describes the disk a few seconds ago. In Inodune, each
  file is taken out of its path and checked before it's deleted, and goes back
  if it isn't the same one.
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
A cleanup program shows a list of caches. You read it, check it and click confirm. It deletes the paths on the list.

Between reading the disk and your click, a few seconds or a few minutes went by. In that time, an editor saved a file, a build recreated a folder, a script swapped one name for another. The path is the same. The file sitting there may not be.

You approved a file, and the program deleted a name.

[Inodune](https://github.com/caiolombello/inodune) is my Linux app that finds development caches and removes what you confirm. Finding the caches is half the work. The other half is dealing with this distance between what was approved and what is on the disk when it's time to delete.

The app was written with help from an AI assistant.

## The name is not the file

On Linux, a name is an entry in a folder that points to a file. The file has its own identity on disk, made of the device and the *inode* number. Swapping the file behind a name is routine: many editors save by writing a new file and putting it in the old one's place.

The obvious protection is to check before deleting:

```text
1. is the file at this path the approved one?   yes
2. delete the path
```

What's missing is whatever happens between step 1 and step 2. The gap is short, but it exists, and step 2 obeys the name. The problem is old and has an acronym, [TOCTOU](https://cwe.mitre.org/data/definitions/367.html): the condition was checked at one moment and used at another.

Keeping the file open doesn't solve it alone. With it open, I know exactly which file I checked. But the Linux call that deletes, [`unlink`](https://man7.org/linux/man-pages/man2/unlink.2.html), takes a name. There is no version that says "delete this name, but only if it's still that file".

## The approval is worth little, on purpose

The first defense is to shrink what a confirmation authorizes. In Inodune, confirming approves a **plan**, not a folder:

- **A closed list.** The plan has every file, with its inode, size, owner, permissions and dates. A new file that shows up in the folder isn't part of it and stays where it is.
- **Valid for two minutes.** The deadline is checked again after the confirmation dialog. If you went for coffee, the plan has expired.
- **One use.** Once executed or refused, it's no good anymore.
- **Only in the program's memory.** You can export the plan as JSON to read it. The exported file authorizes nothing.

The interface doesn't ask for paths to be deleted either. It sends the plan's identifier, and the Rust core is the one that knows what's inside.

## First take it out of the path, then check

For the final gap, the solution was to flip the order. Instead of checking and deleting, the program moves the file, checks what came along, and only then deletes.

| Step | What happens |
| --- | --- |
| 1. Open | The approved file is opened, without following links, and compared with the plan |
| 2. Record | The intention goes to a log on disk |
| 3. Capture | The name is moved to a private area, under a random name |
| 4. Check | Is what arrived in the area the file opened in step 1? |
| 5. Decide | If so, Trash or removal. If not, it goes back to its place |

The gain is in step 3. Moving, within the same disk, is a single operation. After it, the file is in a folder only Inodune uses, and an editor saving to the original path no longer touches it.

If someone swapped the file before the capture, the program captures the wrong file. That's expected. It finds out in step 4, and nothing has been deleted yet.

## Putting it back without breaking anything

Putting it back has its own risk. While the file was in the private area, another program may have created a new one in its place. Restoring the old one would wipe the new one.

Linux has an option for this in [`renameat2`](https://man7.org/linux/man-pages/man2/rename.2.html), `RENAME_NOREPLACE`: move it, unless something already exists at the destination. The restore code fits in one condition:

```rust
if parent_stable(target, parent, parent_rel).is_ok()
    && fs::renameat_with(
        &stage.fd, captured, parent, name, RenameFlags::NOREPLACE,
    ).is_ok()
{
    // back in its place
} else {
    // kept aside, and the report says where
}
```

When the place is taken, both files survive. The new one stays at the origin, and the old one remains in the private area, with its address in the report. It's an ugly outcome, and no data is lost.

## Failing on the side of not deleting

The same choice shows up elsewhere:

- **The Trash failed?** The file stays where it is. The program doesn't move on to permanent deletion on its own.
- **The program crashed halfway?** The log has the intention and no result. That's reported as an unknown state, not as success.
- **How much space was freed?** The report shows the change measured on disk and doesn't credit it to Inodune, because other programs were writing too. And whatever went to the Trash still takes up space.

## Testing the exact second

A race is hard to test because it almost never happens when you want it to. Running it a thousand times and hoping doesn't prove much.

The executor has pause points that only the tests use. The test waits for the file to be opened, makes the swap at that instant and lets it carry on:

```rust
|phase, path| {
    if matches!(phase, Phase::Pinned) && !swapped {
        fs::rename(path, &saved).unwrap();
        fs::write(path, b"replacement personal data").unwrap();
        swapped = true;
    }
}
```

At the end, it demands three things: the report says the cleanup wasn't complete, the new file is intact at the origin, and the old one is also intact in the place it was moved to. There are versions for a symbolic link put in its place, for a folder swapped after the capture and for another program writing to the origin.

## How far this goes

This is a part I don't want to hide at the end of a README:

- **There is still a gap.** Between the last check and the removal inside the private area, a window remains. It's now far from ordinary programs, and Linux offers no way to close it for good.
- **It doesn't protect against a malicious program running as your user.** That program has the same permissions as Inodune and can enter the private area. The protection is against accidents and ordinary concurrency.
- **Only recognized caches.** If the right file is deleted because its format was misidentified, the capture doesn't help. That's why Git repositories and unknown formats are left out.

The [full protocol](https://github.com/caiolombello/inodune/blob/v0.1.14/docs/cleanup-protocol.md) is in the repository, limits included. The project still calls for a human review before a stable version.

## What was tested

For this post I ran the tests of the cleanup module, on version 0.1.14: 38 passed and one, marked as ignored, didn't run. They use temporary folders and include the swaps described above. I didn't clean any real cache to write this text.

## What I'd take to the next project

- **Ask what the confirmation approves.** A path, a file or a content? Only one of them is what the person read on the screen.
- **Give the approval a deadline.** Yesterday's list doesn't describe today's disk. The same goes for a saved `terraform plan`.
- **Move before destroying.** The reversible step comes first, and the check sits between the two.
- **Plan the way back with the same care.** Undoing can also wipe someone's work.
- **Put the swap inside the test.** If the race matters, the test has to cause it, not wait for it.
