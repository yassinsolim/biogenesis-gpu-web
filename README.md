# Biogenesis GPU

Four artificial life simulations that run on WebGL2 in the browser. Simple local rules grow transport networks, gliding creatures, coral and hunting swarms, and you can interfere with all of them.

**Open it: https://yassinsolim.github.io/biogenesis-gpu-web/**

| Physarum | Lenia |
| --- | --- |
| ![Slime mold veins linking a ring of cities](docs/physarum.jpg) | ![A formation of shielded gliders](docs/lenia.jpg) |
| **Gray-Scott** | **Particle Life** |
| ![Colliding reaction waves and the phase map](docs/gray-scott.jpg) | ![Cells with nuclei and membranes](docs/particle-life.jpg) |

## The four exhibits

| Exhibit | Size | Presets | On the plate |
| --- | --- | --- | --- |
| Physarum | 65,536 to 262,144 agents, 512 × 512 trail | Tokyo Rail Ring, Vascular Web, Pulsing Spiral | Add or remove food |
| Lenia | 256 × 256 cells | Orbium Glider Fleet, Self-Replicating Gemium, Scutium Swarm, Symbiotic Petals | Stamp an organism or erase |
| Gray-Scott | 512 × 512 cells | Coral Reef, Mitosis Cells, Fingerprint Maze, Pulsing Solitons, Leopard Spots, Chaos Waves | Paint or wash away chemical V |
| Particle Life | 2,048 to 6,144 particles, 6 species | Predator-Prey Snakes, Cellular Organelles, Orbital Galaxies, Symbiotic Chains | Attract or repel |

- **Phase map (Gray-Scott):** a second simulation whose feed and kill rates vary across the image, so it draws its own map. Click it to use the rates at that point.
- **Force matrix (Particle Life):** each row reacts to each column. Drag a cell up or down, click to add 0.5, or press Mutate Matrix.
- **Links:** the address holds the exhibit, its settings, food, matrix, seed, colormap and speed. It does not hold what you painted.
- **Export:** draws the plate again at 4096 × 4096, or 2048 × 2048 on touch devices. The simulation grid stays the same, so fields are smoothly enlarged.

## How it works

Every simulation keeps its state in float textures and computes the next state in a fragment shader. WebGL2 and `EXT_color_buffer_float` are required.

- **Physarum** follows [Jones (2010)](https://doi.org/10.1162/artl.2010.16.2.16202): an agent smells in three directions, turns, moves and leaves a trail that spreads and fades. Two additions keep small branches alive. Smell saturates, and 0.2% of the agents start again from food on each step.
- **Lenia** follows [Chan (2019)](https://doi.org/10.25088/ComplexSystems.28.3.251), with Gaussian rings as the kernel and a direct convolution. The organisms were found for this project by a random search. They carry the names of the forms they resemble and are not Chan's specimens.
- **Gray-Scott** uses explicit Euler steps with a 9-point Laplacian, 16 per frame at normal speed.
- **Particle Life** compares every particle with every other one. Forces need not be mutual, so momentum is not conserved and chases are possible.

`src/models` holds the same rules in plain TypeScript. The unit tests check those, and the browser tests compare the shaders with them.

## Development

Needs Node 24.

```sh
npm install
npm run dev
npm test               # unit tests
npm run build
npx playwright install chromium
npm run e2e            # tests dist/ in Chromium
E2E_URL=https://yassinsolim.github.io/biogenesis-gpu-web/ npm run e2e
```

## Limits

- 60 FPS was measured on an RTX 5080. Slower GPUs run fewer steps per frame, and touch devices start with the smallest populations. No phone has been tested.
- Without a GPU, the page works but runs slowly.
- The Physarum networks resemble efficient transport networks. They are not optimal ones.

## License

[MIT](LICENSE)
