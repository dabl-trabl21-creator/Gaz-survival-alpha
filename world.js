"use strict";

const BLOCK = Object.freeze({
    AIR: 0,
    GRASS: 1,
    DIRT: 2,
    STONE: 3,
    WOOD: 4,
    LEAVES: 5,
    SAND: 6,
    WATER: 7,
    PLANKS: 8,
    BEDROCK: 9
});

const BLOCK_INFO = [
    { name: "Воздух", color: 0xffffff },
    { name: "Дёрн", color: 0x72ad49 },
    { name: "Земля", color: 0x94613e },
    { name: "Камень", color: 0x8c9094 },
    { name: "Древесина", color: 0x795133 },
    { name: "Листва", color: 0x427e35 },
    { name: "Песок", color: 0xe6ce8d },
    { name: "Вода", color: 0x368bcd },
    { name: "Доски", color: 0xc38b4e },
    { name: "Коренная порода", color: 0x34343b }
];

const CHUNK_SIZE = 16;
const WORLD_HEIGHT = 64;
const SEA_LEVEL = 17;

function solidBlock(id) {
    return id !== BLOCK.AIR && id !== BLOCK.WATER;
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

class WorldNoise {
    constructor(seed) {
        this.seed = seed | 0;
    }

    hash(x, z, salt = 0) {
        let n =
            Math.imul(x, 374761393) ^
            Math.imul(z, 668265263) ^
            this.seed ^
            Math.imul(salt, 144269);

        n = Math.imul(n ^ (n >>> 13), 1274126177);
        n ^= n >>> 16;

        return (n >>> 0) / 4294967296;
    }

    noise(x, z) {
        const x0 = Math.floor(x);
        const z0 = Math.floor(z);

        const fx = x - x0;
        const fz = z - z0;

        const u = fx * fx * (3 - 2 * fx);
        const v = fz * fz * (3 - 2 * fz);

        const a = this.hash(x0, z0);
        const b = this.hash(x0 + 1, z0);
        const c = this.hash(x0, z0 + 1);
        const d = this.hash(x0 + 1, z0 + 1);

        const top = a + (b - a) * u;
        const bottom = c + (d - c) * u;

        return top + (bottom - top) * v;
    }
}

const FACE_DATA = [
    {
        n: [1, 0, 0],
        u: [0, 1, 0],
        v: [0, 0, 1],
        shade: 0.86
    },
    {
        n: [-1, 0, 0],
        u: [0, 0, 1],
        v: [0, 1, 0],
        shade: 0.76
    },
    {
        n: [0, 1, 0],
        u: [0, 0, 1],
        v: [1, 0, 0],
        shade: 1
    },
    {
        n: [0, -1, 0],
        u: [1, 0, 0],
        v: [0, 0, 1],
        shade: 0.59
    },
    {
        n: [0, 0, 1],
        u: [1, 0, 0],
        v: [0, 1, 0],
        shade: 0.9
    },
    {
        n: [0, 0, -1],
        u: [0, 1, 0],
        v: [1, 0, 0],
        shade: 0.8
    }
];

class VoxelWorld {
    constructor(scene, seed = 2026, radius = 2) {
        this.scene = scene;
        this.seed = seed;
        this.noise = new WorldNoise(seed);

        this.radius = radius;

        this.chunks = new Map();
        this.changes = new Map();

        this.dirty = new Set();
        this.queue = [];

        this.lastCX = null;
        this.lastCZ = null;

        this.landMaterial = new THREE.MeshLambertMaterial({
            vertexColors: true
        });

        this.waterMaterial = new THREE.MeshLambertMaterial({
            vertexColors: true,
            transparent: true,
            opacity: 0.66,
            depthWrite: false,
            side: THREE.DoubleSide
        });

        this.colors = BLOCK_INFO.map(
            item => new THREE.Color(item.color)
        );
    }

    key(cx, cz) {
        return cx + "," + cz;
    }

    index(x, y, z) {
        return x + CHUNK_SIZE * (z + CHUNK_SIZE * y);
    }

    terrain(x, z) {
        const n = this.noise;

        const climate = n.noise(
            x / 110 + 45,
            z / 110 + 92
        );

        const humidity = n.noise(
            x / 73 + 9,
            z / 73 - 27
        );

        const hills = n.noise(
            x / 54 - 5,
            z / 54 + 19
        );

        const details = n.noise(
            x / 15 + 81,
            z / 15 + 44
        );

        let height = Math.floor(
            12 + hills * 17 + details * 4
        );

        let biome = "Равнины";

        if (climate > 0.68) {
            biome = "Песчаная долина";
            height = Math.floor(height * 0.8 + 4);
        } else if (humidity > 0.52) {
            biome = "Лес";
        }

        if (height >= 27) {
            biome = "Холмы";
        }

        if (Math.abs(x) < 5 && Math.abs(z) < 5) {
            height = Math.max(height, SEA_LEVEL + 2);
            biome = "Равнины";
        }

        return {
            height: clamp(height, 4, WORLD_HEIGHT - 10),
            biome
        };
    }

    generate(cx, cz) {
        const key = this.key(cx, cz);

        if (this.chunks.has(key)) {
            return this.chunks.get(key);
        }

        const data = new Uint8Array(
            CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT
        );

        const chunk = {
            cx,
            cz,
            data,
            meshes: []
        };

        this.chunks.set(key, chunk);

        const ox = cx * CHUNK_SIZE;
        const oz = cz * CHUNK_SIZE;

        for (let x = 0; x < CHUNK_SIZE; x++) {
            for (let z = 0; z < CHUNK_SIZE; z++) {
                const wx = ox + x;
                const wz = oz + z;

                const terrain = this.terrain(wx, wz);
                const h = terrain.height;

                const sandy =
                    h <= SEA_LEVEL + 1 ||
                    terrain.biome === "Песчаная долина";

                for (let y = 0; y <= h; y++) {
                    let id = BLOCK.STONE;

                    if (y === 0) {
                        id = BLOCK.BEDROCK;
                    } else if (y === h) {
                        id = sandy
                            ? BLOCK.SAND
                            : BLOCK.GRASS;
                    } else if (y >= h - 3) {
                        id = sandy
                            ? BLOCK.SAND
                            : BLOCK.DIRT;
                    }

                    data[this.index(x, y, z)] = id;
                }

                for (let y = h + 1; y <= SEA_LEVEL; y++) {
                    data[this.index(x, y, z)] = BLOCK.WATER;
                }
            }
        }

        const setTreeBlock = (wx, y, wz, id) => {
            const x = wx - ox;
            const z = wz - oz;

            if (
                x < 0 || x >= CHUNK_SIZE ||
                z < 0 || z >= CHUNK_SIZE ||
                y < 1 || y >= WORLD_HEIGHT
            ) {
                return;
            }

            const i = this.index(x, y, z);
            const current = data[i];

            if (
                current === BLOCK.AIR ||
                current === BLOCK.LEAVES
            ) {
                data[i] = id;
            }
        };

        for (let x = -2; x < CHUNK_SIZE + 2; x++) {
            for (let z = -2; z < CHUNK_SIZE + 2; z++) {
                const wx = ox + x;
                const wz = oz + z;

                if (Math.abs(wx) < 5 && Math.abs(wz) < 5) {
                    continue;
                }

                const terrain = this.terrain(wx, wz);

                if (
                    terrain.height <= SEA_LEVEL + 1 ||
                    terrain.biome === "Песчаная долина"
                ) {
                    continue;
                }

                const chance =
                    terrain.biome === "Лес" ? 0.042 : 0.006;

                if (this.noise.hash(wx, wz, 18) > chance) {
                    continue;
                }

                const trunkHeight =
                    4 + Math.floor(this.noise.hash(wx, wz, 19) * 3);

                const top = terrain.height + trunkHeight;

                for (let y = terrain.height + 1; y <= top; y++) {
                    setTreeBlock(wx, y, wz, BLOCK.WOOD);
                }

                for (let dx = -2; dx <= 2; dx++) {
                    for (let dz = -2; dz <= 2; dz++) {
                        for (let dy = -2; dy <= 1; dy++) {
                            const distance =
                                Math.abs(dx) +
                                Math.abs(dz) +
                                Math.abs(dy);

                            if (distance > 4) continue;

                            if (
                                dx === 0 &&
                                dz === 0 &&
                                dy <= 0
                            ) {
                                continue;
                            }

                            setTreeBlock(
                                wx + dx,
                                top + dy,
                                wz + dz,
                                BLOCK.LEAVES
                            );
                        }
                    }
                }
            }
        }

        const edits = this.changes.get(key);

        if (edits) {
            for (const [index, id] of edits) {
                data[index] = id;
            }
        }

        this.markDirty(cx, cz);
        this.markNeighbors(cx, cz);

        return chunk;
    }

    getBlock(x, y, z) {
        x = Math.floor(x);
        y = Math.floor(y);
        z = Math.floor(z);

        if (y < 0) return BLOCK.BEDROCK;
        if (y >= WORLD_HEIGHT) return BLOCK.AIR;

        const cx = Math.floor(x / CHUNK_SIZE);
        const cz = Math.floor(z / CHUNK_SIZE);

        const chunk = this.chunks.get(this.key(cx, cz));

        if (!chunk) return BLOCK.AIR;

        const lx = x - cx * CHUNK_SIZE;
        const lz = z - cz * CHUNK_SIZE;

        return chunk.data[this.index(lx, y, lz)];
    }

    loadedAt(x, z) {
        return this.chunks.has(
            this.key(
                Math.floor(x / CHUNK_SIZE),
                Math.floor(z / CHUNK_SIZE)
            )
        );
    }

    isSolid(x, y, z) {
        if (!this.loadedAt(x, z)) return true;

        return solidBlock(this.getBlock(x, y, z));
    }

    setBlock(x, y, z, id) {
        x = Math.floor(x);
        y = Math.floor(y);
        z = Math.floor(z);

        if (y <= 0 || y >= WORLD_HEIGHT) return false;
        if (!BLOCK_INFO[id]) return false;

        const cx = Math.floor(x / CHUNK_SIZE);
        const cz = Math.floor(z / CHUNK_SIZE);

        const key = this.key(cx, cz);
        const chunk = this.chunks.get(key);

        if (!chunk) return false;

        const lx = x - cx * CHUNK_SIZE;
        const lz = z - cz * CHUNK_SIZE;

        const i = this.index(lx, y, lz);

        if (chunk.data[i] === BLOCK.BEDROCK) return false;
        if (chunk.data[i] === id) return false;

        chunk.data[i] = id;

        if (!this.changes.has(key)) {
            this.changes.set(key, new Map());
        }

        this.changes.get(key).set(i, id);

        this.markDirty(cx, cz);

        if (lx === 0) this.markDirty(cx - 1, cz);
        if (lx === CHUNK_SIZE - 1) this.markDirty(cx + 1, cz);

        if (lz === 0) this.markDirty(cx, cz - 1);
        if (lz === CHUNK_SIZE - 1) this.markDirty(cx, cz + 1);

        return true;
    }

    markDirty(cx, cz) {
        const key = this.key(cx, cz);

        if (this.chunks.has(key)) {
            this.dirty.add(key);
        }
    }

    markNeighbors(cx, cz) {
        this.markDirty(cx + 1, cz);
        this.markDirty(cx - 1, cz);
        this.markDirty(cx, cz + 1);
        this.markDirty(cx, cz - 1);
    }

    clearMeshes(chunk) {
        for (const mesh of chunk.meshes) {
            this.scene.remove(mesh);
            mesh.geometry.dispose();
        }

        chunk.meshes.length = 0;
    }

    buildMesh(chunk) {
        this.clearMeshes(chunk);

        const land = {
            positions: [],
            normals: [],
            colors: [],
            indices: []
        };

        const water = {
            positions: [],
            normals: [],
            colors: [],
            indices: []
        };

        const ox = chunk.cx * CHUNK_SIZE;
        const oz = chunk.cz * CHUNK_SIZE;

        const corners = [
            [-0.5, -0.5],
            [0.5, -0.5],
            [0.5, 0.5],
            [-0.5, 0.5]
        ];

        for (let y = 0; y < WORLD_HEIGHT; y++) {
            for (let z = 0; z < CHUNK_SIZE; z++) {
                for (let x = 0; x < CHUNK_SIZE; x++) {
                    const id = chunk.data[this.index(x, y, z)];

                    if (id === BLOCK.AIR) continue;

                    const wx = ox + x;
                    const wz = oz + z;

                    const isWater = id === BLOCK.WATER;
                    const target = isWater ? water : land;

                    const variation =
                        0.91 +
                        this.noise.hash(wx, wz, y + 100) * 0.12;

                    for (const face of FACE_DATA) {
                        const n = face.n;

                        const neighbor = this.getBlock(
                            wx + n[0],
                            y + n[1],
                            wz + n[2]
                        );

                        if (isWater) {
                            if (neighbor !== BLOCK.AIR) continue;
                        } else {
                            if (solidBlock(neighbor)) continue;
                        }

                        let colorID = id;

                        if (id === BLOCK.GRASS && n[1] !== 1) {
                            colorID = BLOCK.DIRT;
                        }

                        const color = this.colors[colorID];

                        const brightness =
                            face.shade * variation;

                        const base = target.positions.length / 3;

                        for (const corner of corners) {
                            const a = corner[0];
                            const b = corner[1];

                            const px =
                                x + 0.5 + n[0] * 0.5 +
                                face.u[0] * a +
                                face.v[0] * b;

                            let py =
                                y + 0.5 + n[1] * 0.5 +
                                face.u[1] * a +
                                face.v[1] * b;

                            const pz =
                                z + 0.5 + n[2] * 0.5 +
                                face.u[2] * a +
                                face.v[2] * b;

                            if (
                                isWater &&
                                py === y + 1 &&
                                this.getBlock(wx, y + 1, wz) === BLOCK.AIR
                            ) {
                                py -= 0.12;
                            }

                            target.positions.push(px, py, pz);
                            target.normals.push(n[0], n[1], n[2]);

                            target.colors.push(
                                color.r * brightness,
                                color.g * brightness,
                                color.b * brightness
                            );
                        }

                        target.indices.push(
                            base, base + 1, base + 2,
                            base, base + 2, base + 3
                        );
                    }
                }
            }
        }

        const addMesh = (source, material) => {
            if (!source.indices.length) return;

            const geometry = new THREE.BufferGeometry();

            geometry.setAttribute(
                "position",
                new THREE.Float32BufferAttribute(
                    source.positions, 3
                )
            );

            geometry.setAttribute(
                "normal",
                new THREE.Float32BufferAttribute(
                    source.normals, 3
                )
            );

            geometry.setAttribute(
                "color",
                new THREE.Float32BufferAttribute(
                    source.colors, 3
                )
            );

            geometry.setIndex(source.indices);
            geometry.computeBoundingSphere();

            const mesh = new THREE.Mesh(geometry, material);

            mesh.position.set(ox, 0, oz);

            this.scene.add(mesh);
            chunk.meshes.push(mesh);
        };

        addMesh(land, this.landMaterial);
        addMesh(water, this.waterMaterial);
    }

    stream(px, pz) {
        const cx = Math.floor(px / CHUNK_SIZE);
        const cz = Math.floor(pz / CHUNK_SIZE);

        if (cx === this.lastCX && cz === this.lastCZ) {
            return;
        }

        this.lastCX = cx;
        this.lastCZ = cz;

        this.queue = [];

        for (let x = -this.radius; x <= this.radius; x++) {
            for (let z = -this.radius; z <= this.radius; z++) {
                const tx = cx + x;
                const tz = cz + z;

                if (!this.chunks.has(this.key(tx, tz))) {
                    this.queue.push({
                        x: tx,
                        z: tz,
                        distance: x * x + z * z
                    });
                }
            }
        }

        this.queue.sort((a, b) => a.distance - b.distance);

        for (const [key, chunk] of this.chunks) {
            if (
                Math.abs(chunk.cx - cx) > this.radius + 1 ||
                Math.abs(chunk.cz - cz) > this.radius + 1
            ) {
                this.clearMeshes(chunk);
                this.chunks.delete(key);
                this.dirty.delete(key);

                this.markNeighbors(chunk.cx, chunk.cz);
            }
        }
    }

    process() {
        if (this.queue.length) {
            const item = this.queue.shift();

            this.generate(item.x, item.z);
        }

        if (this.dirty.size) {
            const key = this.dirty.values().next().value;

            this.dirty.delete(key);

            const chunk = this.chunks.get(key);

            if (chunk) this.buildMesh(chunk);
        }
    }

    raycast(origin, direction, distance = 5.5) {
        let x = Math.floor(origin.x);
        let y = Math.floor(origin.y);
        let z = Math.floor(origin.z);

        const stepX = Math.sign(direction.x);
        const stepY = Math.sign(direction.y);
        const stepZ = Math.sign(direction.z);

        const dx = direction.x
            ? Math.abs(1 / direction.x)
            : Infinity;

        const dy = direction.y
            ? Math.abs(1 / direction.y)
            : Infinity;

        const dz = direction.z
            ? Math.abs(1 / direction.z)
            : Infinity;

        let tx = stepX
            ? (stepX > 0
                ? x + 1 - origin.x
                : origin.x - x) * dx
            : Infinity;

        let ty = stepY
            ? (stepY > 0
                ? y + 1 - origin.y
                : origin.y - y) * dy
            : Infinity;

        let tz = stepZ
            ? (stepZ > 0
                ? z + 1 - origin.z
                : origin.z - z) * dz
            : Infinity;

        let traveled = 0;

        let previous = { x, y, z };

        while (traveled <= distance) {
            if (!this.loadedAt(x, z)) return null;

            const id = this.getBlock(x, y, z);

            if (solidBlock(id)) {
                return {
                    x, y, z, id,
                    previous,
                    distance: traveled
                };
            }

            previous = { x, y, z };

            if (tx <= ty && tx <= tz) {
                x += stepX;
                traveled = tx;
                tx += dx;
            } else if (ty <= tz) {
                y += stepY;
                traveled = ty;
                ty += dy;
            } else {
                z += stepZ;
                traveled = tz;
                tz += dz;
            }
        }

        return null;
    }
}