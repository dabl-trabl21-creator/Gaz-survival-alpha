"use strict";

class GlebPlayer {
    constructor(scene, camera, world) {
        this.scene = scene;
        this.camera = camera;
        this.world = world;

        this.position = new THREE.Vector3(
            0.5,
            world.terrain(0, 0).height + 1.05,
            0.5
        );

        this.velocity = new THREE.Vector3();

        this.radius = 0.30;
        this.height = 1.80;
        this.eyeHeight = 1.61;

        this.yaw = 0;
        this.pitch = -0.12;

        this.grounded = false;
        this.inWater = false;

        this.walkCycle = 0;
        this.walkAmount = 0;

        this.swing = 0;

        this.thirdPerson = false;
        this.cameraDistance = 4.5;
        this.actualDistance = 0;

        this.jumpQueued = false;

        try {
            this.thirdPerson =
                localStorage.getItem("gas_survival_camera") === "third";
        } catch (error) {
            console.warn("Настройки камеры недоступны.");
        }

        this.model = new THREE.Group();
        this.scene.add(this.model);

        this.createModel();
        this.createFirstPersonHand();

        this.updateCamera(1);
    }

    box(parent, width, height, depth, color, x, y, z) {
        const geometry = new THREE.BoxGeometry(
            width, height, depth
        );

        const material = new THREE.MeshLambertMaterial({
            color
        });

        const mesh = new THREE.Mesh(geometry, material);

        mesh.position.set(x, y, z);

        parent.add(mesh);

        return mesh;
    }

    createModel() {
        const skin = 0xe4b38c;
        const shirt = 0x344f44;
        const pants = 0x314254;
        const boots = 0x28272a;

        this.body = this.box(
            this.model,
            0.54, 0.66, 0.30,
            shirt,
            0, 1.02, 0
        );

        this.head = new THREE.Group();

        this.head.position.y = 1.56;

        this.model.add(this.head);

        this.box(
            this.head,
            0.50, 0.48, 0.48,
            skin,
            0, 0, 0
        );

        this.box(
            this.head,
            0.52, 0.15, 0.50,
            0x392b22,
            0, 0.19, 0
        );

        this.box(
            this.head,
            0.52, 0.30, 0.09,
            0x392b22,
            0, 0.03, 0.21
        );

        for (const side of [-1, 1]) {
            this.box(
                this.head,
                0.185, 0.12, 0.035,
                0x191919,
                side * 0.12, 0.015, -0.25
            );

            this.box(
                this.head,
                0.13, 0.065, 0.04,
                0x87b8ce,
                side * 0.12, 0.015, -0.26
            );
        }

        this.box(
            this.head,
            0.10, 0.025, 0.04,
            0x171717,
            0, 0.015, -0.26
        );

        this.box(
            this.head,
            0.15, 0.025, 0.025,
            0x8b5742,
            0, -0.13, -0.245
        );

        this.arms = [];
        this.legs = [];

        for (const side of [-1, 1]) {
            const arm = new THREE.Group();

            arm.position.set(side * 0.37, 1.30, 0);

            this.model.add(arm);

            this.box(
                arm,
                0.19, 0.32, 0.24,
                shirt,
                0, -0.13, 0
            );

            this.box(
                arm,
                0.18, 0.34, 0.22,
                skin,
                0, -0.44, 0
            );

            this.arms.push(arm);

            const leg = new THREE.Group();

            leg.position.set(side * 0.135, 0.70, 0);

            this.model.add(leg);

            this.box(
                leg,
                0.245, 0.55, 0.26,
                pants,
                0, -0.27, 0
            );

            this.box(
                leg,
                0.25, 0.15, 0.31,
                boots,
                0, -0.625, -0.025
            );

            this.legs.push(leg);
        }
    }

    createFirstPersonHand() {
        this.hand = new THREE.Group();

        this.camera.add(this.hand);

        this.box(
            this.hand,
            0.17, 0.17, 0.42,
            0xe4b38c,
            0, 0, 0
        );

        this.box(
            this.hand,
            0.18, 0.18, 0.26,
            0x344f44,
            0, 0, 0.22
        );

        this.heldBlock = this.box(
            this.hand,
            0.19, 0.19, 0.19,
            0x72ad49,
            0, 0.07, -0.22
        );

        this.heldBlock.rotation.set(0.15, 0.35, 0);
    }

    setHeldBlock(id) {
        this.heldBlock.material.color.setHex(
            BLOCK_INFO[id].color
        );
    }

    toggleCamera() {
        this.thirdPerson = !this.thirdPerson;

        try {
            localStorage.setItem(
                "gas_survival_camera",
                this.thirdPerson ? "third" : "first"
            );
        } catch (error) {
            console.warn("Не удалось сохранить режим камеры.");
        }
    }

    look(dx, dy) {
        this.yaw -= dx;
        this.pitch = clamp(
            this.pitch - dy,
            -1.53,
            1.53
        );
    }

    eyePosition() {
        return new THREE.Vector3(
            this.position.x,
            this.position.y + this.eyeHeight,
            this.position.z
        );
    }

    direction() {
        return new THREE.Vector3(
            -Math.sin(this.yaw) * Math.cos(this.pitch),
            Math.sin(this.pitch),
            -Math.cos(this.yaw) * Math.cos(this.pitch)
        ).normalize();
    }

    overlapsBlock(x, y, z) {
        const p = this.position;
        const r = this.radius;

        return (
            p.x + r > x &&
            p.x - r < x + 1 &&
            p.y + this.height > y &&
            p.y < y + 1 &&
            p.z + r > z &&
            p.z - r < z + 1
        );
    }

    collides(position) {
        const r = this.radius;
        const e = 0.00001;

        const minX = Math.floor(position.x - r + e);
        const maxX = Math.floor(position.x + r - e);

        const minY = Math.floor(position.y + e);
        const maxY = Math.floor(position.y + this.height - e);

        const minZ = Math.floor(position.z - r + e);
        const maxZ = Math.floor(position.z + r - e);

        for (let x = minX; x <= maxX; x++) {
            for (let y = minY; y <= maxY; y++) {
                for (let z = minZ; z <= maxZ; z++) {
                    if (this.world.isSolid(x, y, z)) {
                        return true;
                    }
                }
            }
        }

        return false;
    }

    moveAxis(axis, amount) {
        if (Math.abs(amount) < 0.000001) return;

        const start = this.position[axis];

        this.position[axis] += amount;

        if (!this.collides(this.position)) return;

        let low = 0;
        let high = 1;

        for (let i = 0; i < 12; i++) {
            const middle = (low + high) * 0.5;

            this.position[axis] = start + amount * middle;

            if (this.collides(this.position)) {
                high = middle;
            } else {
                low = middle;
            }
        }

        this.position[axis] = start + amount * low;

        if (axis === "y" && amount < 0) {
            this.grounded = true;
        }

        this.velocity[axis] = 0;
    }

    physics(dt, input) {
        const p = this.position;

        this.inWater =
            this.world.getBlock(
                p.x,
                p.y + 0.65,
                p.z
            ) === BLOCK.WATER;

        let forward = input.forward;
        let right = input.right;

        const magnitude = Math.hypot(forward, right);

        if (magnitude > 1) {
            forward /= magnitude;
            right /= magnitude;
        }

        let speed = input.run ? 6.4 : 4.25;

        if (this.inWater) speed = 2.65;

        const sin = Math.sin(this.yaw);
        const cos = Math.cos(this.yaw);

        const targetX =
            (-sin * forward + cos * right) * speed;

        const targetZ =
            (-cos * forward - sin * right) * speed;

        const acceleration = this.grounded ? 22 : 8;

        const blend = 1 - Math.exp(-acceleration * dt);

        this.velocity.x +=
            (targetX - this.velocity.x) * blend;

        this.velocity.z +=
            (targetZ - this.velocity.z) * blend;

        if (this.inWater) {
            this.velocity.y -= 5 * dt;

            this.velocity.y = Math.max(
                this.velocity.y, -2.2
            );

            if (input.jump || this.jumpQueued) {
                this.velocity.y = 4.8;
            }
        } else {
            if (
                this.jumpQueued &&
                this.grounded
            ) {
                this.velocity.y = 8.1;
                this.grounded = false;
            }

            this.velocity.y -= 24 * dt;

            this.velocity.y = Math.max(
                this.velocity.y, -28
            );
        }

        this.jumpQueued = false;
        this.grounded = false;

        this.moveAxis("x", this.velocity.x * dt);
        this.moveAxis("z", this.velocity.z * dt);
        this.moveAxis("y", this.velocity.y * dt);

        const horizontalSpeed = Math.hypot(
            this.velocity.x,
            this.velocity.z
        );

        const moving =
            this.grounded || this.inWater
                ? Math.min(horizontalSpeed / 4, 1)
                : 0;

        this.walkAmount +=
            (moving - this.walkAmount) * (1 - Math.exp(-14 * dt));

        this.walkCycle += horizontalSpeed * dt * 2.5;

        this.swing = Math.max(0, this.swing - dt * 3.8);

        if (p.y < -10) {
            p.set(
                0.5,
                this.world.terrain(0, 0).height + 2,
                0.5
            );

            this.velocity.set(0, 0, 0);
        }
    }

    attackAnimation() {
        this.swing = 1;
    }

    blockedCamera(point) {
        const r = 0.17;

        for (const dx of [-r, r]) {
            for (const dy of [-r, r]) {
                for (const dz of [-r, r]) {
                    if (
                        this.world.isSolid(
                            point.x + dx,
                            point.y + dy,
                            point.z + dz
                        )
                    ) {
                        return true;
                    }
                }
            }
        }

        return false;
    }

    updateCamera(dt) {
        const eye = this.eyePosition();
        const dir = this.direction();

        const desired = this.thirdPerson
            ? this.cameraDistance
            : 0;

        this.actualDistance +=
            (desired - this.actualDistance) *
            (1 - Math.exp(-12 * dt));

        let safeDistance = 0;

        const test = new THREE.Vector3();

        if (this.actualDistance > 0.05) {
            for (
                let d = 0.08;
                d <= this.actualDistance;
                d += 0.08
            ) {
                test.copy(eye).addScaledVector(dir, -d);

                if (this.blockedCamera(test)) break;

                safeDistance = d;
            }
        }

        const firstPerson = safeDistance < 0.65;

        this.camera.position.copy(eye);

        if (!firstPerson) {
            this.camera.position.addScaledVector(
                dir, -safeDistance
            );
        } else {
            this.camera.position.y +=
                Math.sin(this.walkCycle * 2) *
                0.027 *
                this.walkAmount;
        }

        this.camera.rotation.order = "YXZ";
        this.camera.rotation.set(
            this.pitch,
            this.yaw,
            0,
            "YXZ"
        );

        this.model.visible = !firstPerson;
        this.hand.visible = firstPerson;

        this.model.position.copy(this.position);
        this.model.rotation.y = this.yaw;

        this.head.rotation.x = this.pitch;

        const walk =
            Math.sin(this.walkCycle) *
            this.walkAmount *
            0.65;

        const hit = Math.sin(this.swing * Math.PI);

        this.legs[0].rotation.x = walk;
        this.legs[1].rotation.x = -walk;

        this.arms[0].rotation.x = -walk;
        this.arms[1].rotation.x = walk + hit * 1.6;

        if (!this.grounded && !this.inWater) {
            this.legs[0].rotation.x = 0.3;
            this.legs[1].rotation.x = -0.3;
        }

        this.hand.position.set(
            0.31 - hit * 0.12,
            -0.28 +
                Math.sin(this.walkCycle * 2) *
                0.015 *
                this.walkAmount +
                hit * 0.08,
            -0.53 - hit * 0.20
        );

        this.hand.rotation.set(
            -0.28 + hit * 0.65,
            -0.19,
            -0.08
        );
    }
}