# Sleepy Owl Barista

A tiny, very sleepy owl barista pours steamed milk into an oversized ceramic
mug and produces his first latte-art heart — proudly crooked. One eye is
half-mast, the head feathers are a mess, and the Z's are still drifting.

Entry for the make.fun bounty
[Brewed to Perfection: A Sleepy Owl Barista's First Latte Art](https://make.fun/competitions/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db).

![Bounty](https://make.fun/badge/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db.svg)
![Rank](https://make.fun/badge/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db/bountyprojext/sleepy-owl-barista-0717/rank.svg)
![Reward](https://make.fun/badge/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db/bountyprojext/sleepy-owl-barista-0717/reward.svg)

## How it works

`main.ts` paints the whole 1024×1024 illustration procedurally — no image
assets, no dependencies. A small rasteriser draws ellipses, polygons, rings
and tapered Bézier strokes at 3× supersampling, box-downscales for smooth
edges, and encodes the PNG with Node's built-in `zlib`.

```sh
node main.ts            # writes /output/entry.png
node main.ts out.png    # writes to a chosen path instead
```

Requires Node 22.18+ (runs TypeScript directly).

## License

MIT — see [LICENSE](LICENSE).
