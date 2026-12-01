# Third-party notices

## Lucide icons

The bolt shape (`zap`) in `icons/plugin.svg` and `icons/category.svg`, and the plugin and category PNG images rendered from them, are based on an icon from [Lucide](https://lucide.dev), licensed under the ISC License:

```
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

## Phosphor Icons

The Micup action images in `imgs/actions/` (mute, deafen, status, voice channel, camera, volume and performance mode) are rendered from [Phosphor Icons](https://phosphoricons.com) at the "fill" weight, taken from the `@phosphor-icons/core` package and licensed under the MIT License:

```
MIT License

Copyright (c) 2023 Phosphor Icons

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Micup uses the same icon set in its own interface, so the keys match the app without copying anything out of it.

## Bundled npm packages

The compiled plugin (`bin/plugin.js`) bundles the following packages, all licensed under the MIT License:

| Package | License |
| --- | --- |
| [`@elgato/streamdeck`](https://github.com/elgatosf/streamdeck) | MIT |
| [`@elgato/utils`](https://github.com/elgatosf/utils) | MIT |
| [`ws`](https://github.com/websockets/ws) | MIT |
| [`zod`](https://github.com/colinhacks/zod) | MIT |

The full license text of each package is included in its folder under `node_modules/` after running `npm install`.
