---
title: "A camera that follows your face without making anyone seasick"
description: >-
  Finding the face is the ready-made part of automatic framing. The hard part
  is deciding when to move, how fast, and what to do when detection fails.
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
You're on a call and lean over to grab your coffee. A camera with automatic framing has to respond to that. If it jumps straight to the new position, whoever is watching feels a jolt. If it shakes with every detector reading, the picture looks like it was filmed on a boat.

[Enquadra](https://github.com/caiolombello/enquadra) is my webcam control app for Linux. It exists because Logitech doesn't offer the Brio 500 app for the system. One of its features is following the face with a crop of the image, all processed on the computer itself.

Finding the face comes ready-made: a small model called [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet), used through OpenCV, does that. The work is in turning late, shaky answers into movement nobody notices.

## Two separate rhythms

Video can't wait for the detector. If every frame depends on a detection, one slow reading becomes a freeze for everyone in the meeting.

So there are two rhythms. Detection runs in its own thread, on a 320 × 320 pixel copy, at most ten times per second. Video keeps its own pace and uses the latest answer available.

Two rules keep this healthy:

- **Only the most recent frame waits in line.** If the detector falls behind, older ones are dropped. Knowing where the face was two seconds ago doesn't help.
- **An answer is good for 0.35 seconds.** After that the program treats it as no face, instead of following an old position.

## Move a fraction of the way

With the target set, the crop covers part of the remaining distance on every frame. The movement starts fast and slows down as it arrives, which looks natural.

The naive version uses a fixed fraction, such as 10% per frame. It works on your machine and behaves differently on another, because 60 frames per second give twice as many steps as 30.

Enquadra computes the fraction from the time that passed:

```python
alpha = 1.0 - math.exp(-elapsed / 0.22)
center = current + (desired - current) * alpha
```

The `0.22` is a constant in seconds: after that time, the crop has covered about 63% of the way. Frames further apart take bigger steps, and the path is the same.

I ran the function with a synthetic face sitting off center and compared it with the fixed fraction. The table shows how much of the way was covered in 0.4 seconds:

| Frames per second | 10% per frame | By time |
| --- | --- | --- |
| 15 | 47% | 84% |
| 30 | 72% | 84% |
| 60 | 92% | 84% |

This matters even with video set to 30 frames. When the machine gets busy and drops some, the fixed fraction makes the camera slower at exactly the wrong moment.

## Pick a person and stay with them

If someone walks behind you, there are two faces in the picture. Always picking the largest sounds reasonable, until both are nearly the same size. The detector wobbles a little on each reading, and the largest keeps changing.

I simulated that: two equal faces, with a little noise in the measurements, over 100 readings. The largest face rule switched people 52 times. Enquadra's rule never did.

It compares each face with the one chosen before. If one of them still overlaps the previous position, it stays the target, unless another has at least 1.8 times its area. In the simulation, a second face 1.7 times larger didn't take the camera; one 1.9 times larger did.

The position is blended too: 65% of the previous one and 35% of the new one. That absorbs part of the shaking even before the smooth movement.

It's how a thermostat works. It turns on at one temperature and off at another, so it doesn't keep flipping around a single number.

## When the face disappears

You turned to the window, and the detector finds nobody. Going back to the wide view right away would make the picture open and close with every glance to the side.

Enquadra holds the framing for two seconds. If the face doesn't come back, it returns to the manual framing with the same smooth movement. In the simulation, zoom was still at 1.5 after 1.9 seconds without a face, dropped to 1.13 at 2.3 seconds and was practically at 1 by 3.

Notice that "I didn't find a face" doesn't become "nobody is there". One empty reading is little evidence for moving the camera.

## How far this goes

The simulation also showed a flaw I wouldn't have seen by skimming the code.

- **One miss is enough to switch people.** With two faces in the picture, if the detector loses the chosen one in a single reading and still sees the other, the camera moves to the other. When the first comes back, it doesn't return. The two seconds of patience apply to a picture with no face at all, and not to the target that vanished. Giving it the same tolerance is the fix that makes sense.
- **There is no dead zone.** A tiny shift of the face still moves the crop, slowly. Ignoring small changes would make the picture steadier.
- **Cropping costs resolution.** The zoom is digital and goes up to 4 times. The tighter it gets, the fewer pixels are left.
- **It's an alpha version.** The project was validated on a single piece of hardware: the Brio 500, on Ubuntu 26.04.

## What was tested

I ran the project's 10 framing tests, all passing, and the simulation described above, which calls Enquadra's own functions. The framing code is the one in [version 0.1.0-alpha.1](https://github.com/caiolombello/enquadra/blob/v0.1.0-alpha.1/brio_control/framing.py).

The faces were synthetic rectangles. I didn't turn on the camera or measure detection quality for this post, so the numbers are about movement and target choice, not about accuracy on real people.

## What I'd take to the next project

- **Separate the rhythm of measuring from the rhythm of acting.** The slow part informs; the fast part doesn't wait for it.
- **Use time, not a count of steps.** It holds for animation, network retries and moving averages of metrics.
- **Give measurements an expiry date.** Old data that looks new is worse than none.
- **Ask for more to switch than to stay.** Two limits end the flipping that a single one causes.
- **Simulate one failed reading.** The perfect case always passes. The flaw showed up when I erased a face for an instant.
