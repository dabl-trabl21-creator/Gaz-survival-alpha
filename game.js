"use strict";

(() => {
    const $ = id => document.getElementById(id);

    if (typeof THREE === "undefined") {
        $("status").textContent =
            "Three.js не загрузился. Проверь интернет.";

        $("error").hidden = false;

        $("error").textContent =
            "Не удалось загрузить Three.js через CDN.";

        return;
    }

    const touch =
        matchMedia("(pointer: coarse)").matches ||
        navigator.maxTouchPoints > 1;

    if (touch) {
        document.body.classList.add("touch");
    }

    const scene = new THREE.Scene();

    const skyColor = new THREE.Color(0x91cbed);

    scene.background = skyColor;

    const renderRadius = touch ? 2 : 3;

    scene.fog = new THREE.Fog(
        0xa8cee0,
        touch ? 16 : 25,
        touch ? 33 : 49
    );

    const camera = new THREE.PerspectiveCamera(
        74,
        innerWidth / innerHeight,
        0.045,
        180
    );

    scene.add(camera);

    const renderer = new THREE.WebGLRenderer({
        antialias: !touch,
        powerPreference: "high-performance"
    });

    renderer.setSize(innerWidth, innerHeight);

    renderer.setPixelRatio(
        Math.min(
            devicePixelRatio || 1,
            touch ? 1.35 : 1.75
        )
    );

    renderer.outputColorSpace = THREE.SRGBColorSpace;

    $("viewport").appendChild(renderer.domElement);

    const canvas = renderer.domElement;

    canvas.addEventListener("webglcontextlost", event => {
        event.preventDefault();

        $("error").hidden = false;

        $("error").textContent =
            "WebGL-контекст потерян. Перезагрузи страницу.";
    });

    const ambient = new THREE.HemisphereLight(
        0xd6edff,
        0x92826e,
        1.65
    );

    scene.add(ambient);

    const sunLight = new THREE.DirectionalLight(
        0xfff1cf,
        1.65
    );

    sunLight.position.set(40, 75, 25);

    scene.add(sunLight);

    const sun = new THREE.Mesh(
        new THREE.BoxGeometry(8, 8, 1),
        new THREE.MeshBasicMaterial({
            color: 0xffefaa,
            fog: false
        })
    );

    scene.add(sun);

    const cloudGroup = new THREE.Group();

    const cloudMaterial = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.76,
        depthWrite: false
    });

    for (let i = 0; i < 15; i++) {
        const cloud = new THREE.Mesh(
            new THREE.BoxGeometry(
                5 + Math.random() * 9,
                1.2 + Math.random(),
                3 + Math.random() * 5
            ),
            cloudMaterial
        );

        cloud.position.set(
            Math.random() * 100 - 50,
            37 + Math.random() * 6,
            Math.random() * 100 - 50
        );

        cloudGroup.add(cloud);
    }

    scene.add(cloudGroup);

    const world = new VoxelWorld(
        scene,
        202607,
        renderRadius
    );

    for (let cx = -1; cx <= 1; cx++) {
        for (let cz = -1; cz <= 1; cz++) {
            world.generate(cx, cz);
        }
    }

    world.stream(0.5, 0.5);

    const player = new GlebPlayer(
        scene,
        camera,
        world
    );

    const selection = new THREE.LineSegments(
        new THREE.EdgesGeometry(
            new THREE.BoxGeometry(1.005, 1.005, 1.005)
        ),

        new THREE.LineBasicMaterial({
            color: 0xffffff
        })
    );

    selection.visible = false;

    scene.add(selection);

    const preview = new THREE.Mesh(
        new THREE.BoxGeometry(0.985, 0.985, 0.985),

        new THREE.MeshBasicMaterial({
            color: 0x94ff72,
            transparent: true,
            opacity: 0.16,
            depthWrite: false
        })
    );

    preview.visible = false;

    scene.add(preview);

    const hotbar = [
        BLOCK.GRASS,
        BLOCK.DIRT,
        BLOCK.STONE,
        BLOCK.WOOD,
        BLOCK.LEAVES,
        BLOCK.SAND,
        BLOCK.PLANKS
    ];

    let selected = 0;

    let playing = false;
    let started = false;
    let ready = false;

    let attackHeld = false;
    let placeHeld = false;

    let actionCooldown = 0;

    let currentHit = null;

    let messageTimeout = 0;

    const keys = Object.create(null);

    const mobile = {
        x: 0,
        y: 0,
        jump: false,
        run: false
    };

    function message(text, duration = 2200) {
        $("message").textContent = text;

        clearTimeout(messageTimeout);

        messageTimeout = setTimeout(() => {
            $("message").textContent = "";
        }, duration);
    }

    function selectSlot(index) {
        if (index < 0 || index >= hotbar.length) return;

        selected = index;

        const id = hotbar[index];

        player.setHeldBlock(id);

        $("selectedName").textContent =
            BLOCK_INFO[id].name;

        const slots = $("hotbar").children;

        for (let i = 0; i < slots.length; i++) {
            slots[i].classList.toggle(
                "active",
                i === selected
            );
        }
    }

    function createHotbar() {
        $("hotbar").replaceChildren();

        hotbar.forEach((id, index) => {
            const slot = document.createElement("button");

            slot.className = "slot";
            slot.title = BLOCK_INFO[id].name;

            const icon = document.createElement("div");

            icon.className = "blockIcon";

            icon.style.backgroundColor =
                "#" +
                BLOCK_INFO[id].color
                    .toString(16)
                    .padStart(6, "0");

            const number = document.createElement("span");

            number.className = "slotNum";
            number.textContent = index + 1;

            slot.append(icon, number);

            slot.addEventListener("pointerdown", event => {
                event.preventDefault();
                selectSlot(index);
            });

            $("hotbar").appendChild(slot);
        });

        selectSlot(0);
    }

    createHotbar();

    function clearInputs() {
        for (const key in keys) {
            keys[key] = false;
        }

        mobile.x = 0;
        mobile.y = 0;
        mobile.run = false;
        mobile.jump = false;

        attackHeld = false;
        placeHeld = false;

        player.jumpQueued = false;

        $("stick").style.transform = "";
    }

    function enterGame() {
        if (!ready) return;

        playing = true;

        $("menu").hidden = true;
        $("hud").hidden = false;

        if (!touch && canvas.requestPointerLock) {
            try {
                const result = canvas.requestPointerLock();

                if (result && result.catch) {
                    result.catch(() => {
                        message("Зажми мышь для обзора");
                    });
                }
            } catch (error) {
                message("Зажми мышь для обзора");
            }
        }

        if (!started) {
            started = true;

            message(
                "Глеб: «Надо срочно строить дом!»",
                3200
            );
        }

        $("start").textContent = "Продолжить";
    }

    function pauseGame() {
        if (!playing) return;

        playing = false;

        clearInputs();

        $("menu").hidden = false;
        $("hud").hidden = true;

        $("start").textContent = "Продолжить";
        $("status").textContent = "Игра приостановлена";

        if (document.pointerLockElement) {
            document.exitPointerLock();
        }
    }

    $("start").addEventListener("click", enterGame);

    $("controls").addEventListener("click", () => {
        $("help").hidden = !$("help").hidden;
    });

    $("fullscreen").addEventListener("click", async () => {
        try {
            if (document.fullscreenElement) {
                await document.exitFullscreen();
            } else if (
                document.documentElement.requestFullscreen
            ) {
                await document.documentElement.requestFullscreen();
            } else {
                $("status").textContent =
                    "Полный экран не поддерживается этим браузером.";
            }
        } catch (error) {
            $("status").textContent =
                "Браузер не разрешил полноэкранный режим.";
        }
    });

    document.addEventListener("pointerlockchange", () => {
        if (
            !document.pointerLockElement &&
            playing &&
            !touch
        ) {
            pauseGame();
        }
    });

    window.addEventListener("keydown", event => {
        if (
            event.code === "F5" ||
            event.code === "Space"
        ) {
            event.preventDefault();
        }

        if (event.code === "Escape") {
            if (playing) pauseGame();
            return;
        }

        if (!playing) return;

        keys[event.code] = true;

        if (event.repeat) return;

        if (event.code === "Space") {
            player.jumpQueued = true;
        }

        if (
            event.code === "F5" ||
            event.code === "KeyV"
        ) {
            player.toggleCamera();

            message(
                player.thirdPerson
                    ? "Вид от третьего лица"
                    : "Вид от первого лица",
                1100
            );
        }

        if (/^Digit[1-7]$/.test(event.code)) {
            selectSlot(Number(event.code.slice(-1)) - 1);
        }
    });

    window.addEventListener("keyup", event => {
        keys[event.code] = false;
    });

    document.addEventListener("contextmenu", event => {
        event.preventDefault();
    });

    document.addEventListener("mousemove", event => {
        if (!playing) return;

        if (document.pointerLockElement === canvas) {
            player.look(
                event.movementX * 0.0023,
                event.movementY * 0.0023
            );
        }
    });

    canvas.addEventListener("mousedown", event => {
        if (!playing) return;

        if (document.pointerLockElement !== canvas) {
            return;
        }

        if (event.button === 0) {
            attackHeld = true;
            performAction(false);
        }

        if (event.button === 2) {
            placeHeld = true;
            performAction(true);
        }
    });

    window.addEventListener("mouseup", event => {
        if (event.button === 0) attackHeld = false;
        if (event.button === 2) placeHeld = false;
    });

    canvas.addEventListener("wheel", event => {
        if (!playing) return;

        event.preventDefault();

        if (player.thirdPerson) {
            player.cameraDistance = clamp(
                player.cameraDistance +
                    Math.sign(event.deltaY) * 0.5,
                1.5,
                8
            );
        } else {
            selectSlot(
                (
                    selected +
                    Math.sign(event.deltaY) +
                    hotbar.length
                ) % hotbar.length
            );
        }
    }, { passive: false });

    let lookPointer = null;
    let previousX = 0;
    let previousY = 0;

    let dragStartX = 0;
    let dragStartY = 0;
    let dragButton = 0;

    canvas.addEventListener("pointerdown", event => {
        if (
            !playing ||
            document.pointerLockElement === canvas ||
            lookPointer !== null
        ) {
            return;
        }

        lookPointer = event.pointerId;

        previousX = dragStartX = event.clientX;
        previousY = dragStartY = event.clientY;

        dragButton = event.button;

        canvas.setPointerCapture(event.pointerId);
    });

    canvas.addEventListener("pointermove", event => {
        if (
            !playing ||
            lookPointer !== event.pointerId
        ) {
            return;
        }

        const dx = event.clientX - previousX;
        const dy = event.clientY - previousY;

        previousX = event.clientX;
        previousY = event.clientY;

        const sensitivity =
            event.pointerType === "mouse"
                ? 0.003
                : 0.0045;

        player.look(
            dx * sensitivity,
            dy * sensitivity
        );
    });

    function releaseLook(event) {
        if (event.pointerId !== lookPointer) return;

        if (
            playing &&
            event.type === "pointerup" &&
            event.pointerType === "mouse" &&
            Math.hypot(
                event.clientX - dragStartX,
                event.clientY - dragStartY
            ) < 5
        ) {
            performAction(dragButton === 2);
        }

        lookPointer = null;
    }

    canvas.addEventListener("pointerup", releaseLook);
    canvas.addEventListener("pointercancel", releaseLook);

    const joystick = $("joystick");

    let joystickPointer = null;

    function updateJoystick(event) {
        if (event.pointerId !== joystickPointer) return;

        const rect = joystick.getBoundingClientRect();

        let dx = event.clientX - rect.left - rect.width / 2;
        let dy = event.clientY - rect.top - rect.height / 2;

        const maxRadius = rect.width * 0.33;

        const distance = Math.hypot(dx, dy);

        if (distance > maxRadius) {
            dx *= maxRadius / distance;
            dy *= maxRadius / distance;
        }

        mobile.x = dx / maxRadius;
        mobile.y = -dy / maxRadius;

        const scale = joystick.offsetWidth / rect.width;

        $("stick").style.transform =
            `translate(${dx * scale}px, ${dy * scale}px)`;
    }

    joystick.addEventListener("pointerdown", event => {
        event.preventDefault();

        joystickPointer = event.pointerId;

        joystick.setPointerCapture(event.pointerId);

        updateJoystick(event);
    });

    joystick.addEventListener("pointermove", updateJoystick);

    function releaseJoystick(event) {
        if (event.pointerId !== joystickPointer) return;

        joystickPointer = null;

        mobile.x = 0;
        mobile.y = 0;

        $("stick").style.transform = "";
    }

    joystick.addEventListener("pointerup", releaseJoystick);
    joystick.addEventListener("pointercancel", releaseJoystick);

    function holdButton(id, down, up) {
        const button = $(id);

        button.addEventListener("pointerdown", event => {
            event.preventDefault();

            if (!playing) return;

            button.setPointerCapture(event.pointerId);

            down();
        });

        button.addEventListener("pointerup", up);
        button.addEventListener("pointercancel", up);
        button.addEventListener("lostpointercapture", up);
    }

    holdButton(
        "jump",
        () => {
            mobile.jump = true;
            player.jumpQueued = true;
        },
        () => {
            mobile.jump = false;
        }
    );

    holdButton(
        "run",
        () => {
            mobile.run = true;
        },
        () => {
            mobile.run = false;
        }
    );

    holdButton(
        "attack",
        () => {
            attackHeld = true;
            performAction(false);
        },
        () => {
            attackHeld = false;
        }
    );

    holdButton(
        "place",
        () => {
            placeHeld = true;
            performAction(true);
        },
        () => {
            placeHeld = false;
        }
    );

    $("cameraBtn").addEventListener("pointerdown", event => {
        event.preventDefault();

        player.toggleCamera();
    });

    $("pauseBtn").addEventListener("pointerdown", event => {
        event.preventDefault();

        pauseGame();
    });

    function getInput() {
        return {
            forward:
                Number(!!keys.KeyW) -
                Number(!!keys.KeyS) +
                mobile.y,

            right:
                Number(!!keys.KeyD) -
                Number(!!keys.KeyA) +
                mobile.x,

            jump:
                !!keys.Space ||
                mobile.jump,

            run:
                !!keys.ShiftLeft ||
                !!keys.ShiftRight ||
                mobile.run
        };
    }

    function canPlace(position) {
        if (!position) return false;

        const { x, y, z } = position;

        if (y <= 0 || y >= WORLD_HEIGHT) return false;

        if (!world.loadedAt(x, z)) return false;

        if (player.overlapsBlock(x, y, z)) return false;

        const id = world.getBlock(x, y, z);

        return (
            id === BLOCK.AIR ||
            id === BLOCK.WATER
        );
    }

    function findTarget() {
        return world.raycast(
            player.eyePosition(),
            player.direction(),
            5.5
        );
    }

    function updateSelection() {
        currentHit = findTarget();

        if (!currentHit) {
            selection.visible = false;
            preview.visible = false;
            return;
        }

        selection.visible = true;

        selection.position.set(
            currentHit.x + 0.5,
            currentHit.y + 0.5,
            currentHit.z + 0.5
        );

        const position = currentHit.previous;

        preview.visible = canPlace(position);

        if (preview.visible) {
            preview.position.set(
                position.x + 0.5,
                position.y + 0.5,
                position.z + 0.5
            );
        }
    }

    function performAction(placeBlock) {
        if (!playing || actionCooldown > 0) return;

        const hit = findTarget();

        player.attackAnimation();

        actionCooldown = placeBlock ? 0.22 : 0.25;

        if (!hit) return;

        if (placeBlock) {
            const position = hit.previous;

            if (!canPlace(position)) return;

            world.setBlock(
                position.x,
                position.y,
                position.z,
                hotbar[selected]
            );
        } else {
            if (hit.id === BLOCK.BEDROCK) {
                message("Глеб: «Это даже я не сломаю.»");
                return;
            }

            world.setBlock(
                hit.x,
                hit.y,
                hit.z,
                BLOCK.AIR
            );
        }

        updateSelection();
    }

    function runDiagnostics() {
        const checks = [];

        function check(condition, name) {
            if (!condition) {
                throw new Error(
                    "Проверка не пройдена: " + name
                );
            }

            checks.push(name);
        }

        check(
            renderer.getContext() !== null,
            "WebGL"
        );

        check(
            world.chunks.size >= 9,
            "Стартовые чанки"
        );

        check(
            world.getBlock(0, 0, 0) === BLOCK.BEDROCK,
            "Коренная порода"
        );

        check(
            world.loadedAt(-1, -1),
            "Отрицательные координаты"
        );

        check(
            !player.collides(player.position),
            "Свободная точка появления"
        );

        const original = world.getBlock(2, 55, 2);

        check(
            world.setBlock(2, 55, 2, BLOCK.STONE),
            "Установка блока"
        );

        check(
            world.getBlock(2, 55, 2) === BLOCK.STONE,
            "Чтение блока"
        );

        const testHit = world.raycast(
            new THREE.Vector3(2.5, 58, 2.5),
            new THREE.Vector3(0, -1, 0),
            6
        );

        check(
            testHit && testHit.y === 55,
            "Луч взаимодействия"
        );

        check(
            world.setBlock(2, 55, 2, original),
            "Разрушение блока"
        );

        check(
            world.getBlock(2, 55, 2) === original,
            "Восстановление тестовой позиции"
        );

        console.info(
            "GAS AUTHORITY — диагностика:",
            checks
        );

        return checks.length;
    }

    const diagnosticCount = runDiagnostics();

    let fpsFrames = 0;
    let fpsTime = 0;
    let fps = 0;

    let previousTime = performance.now();
    let accumulator = 0;

    const fixedStep = 1 / 90;

    function updateDebug(dt) {
        fpsFrames++;
        fpsTime += dt;

        if (fpsTime < 0.5) return;

        fps = Math.round(fpsFrames / fpsTime);

        fpsFrames = 0;
        fpsTime = 0;

        const p = player.position;

        const biome = world.terrain(
            Math.floor(p.x),
            Math.floor(p.z)
        ).biome;

        $("debug").textContent =
            `GAS SURVIVAL 0.1 | ${fps} FPS\n` +
            `XYZ ${p.x.toFixed(1)} ` +
            `${p.y.toFixed(1)} ` +
            `${p.z.toFixed(1)}\n` +
            `${player.inWater ? "Вода" : biome}\n` +
            `Чанки: ${world.chunks.size} | ` +
            `${player.thirdPerson ? "3-е лицо" : "1-е лицо"}`;
    }

    function updateEnvironment(dt) {
        const p = player.position;

        sun.position.set(
            p.x + 57,
            p.y + 68,
            p.z + 48
        );

        sun.lookAt(camera.position);

        cloudGroup.position.x = p.x;
        cloudGroup.position.z = p.z;

        for (const cloud of cloudGroup.children) {
            cloud.position.x += dt * 0.48;

            if (cloud.position.x > 50) {
                cloud.position.x = -50;
            }
        }

        const underwater =
            world.getBlock(
                camera.position.x,
                camera.position.y,
                camera.position.z
            ) === BLOCK.WATER;

        if (underwater) {
            scene.background.setHex(0x216290);
            scene.fog.color.setHex(0x216290);
            scene.fog.near = 0.5;
            scene.fog.far = 12;
        } else {
            scene.background.setHex(0x91cbed);
            scene.fog.color.setHex(0xa8cee0);
            scene.fog.near = touch ? 16 : 25;
            scene.fog.far = touch ? 33 : 49;
        }
    }

    function frame(time) {
        const dt = Math.min(
            (time - previousTime) / 1000,
            0.075
        );

        previousTime = time;

        world.process();

        if (!ready) {
            const pending =
                world.queue.length + world.dirty.size;

            $("status").textContent =
                `Генерация мира... Осталось задач: ${pending}`;

            if (pending === 0) {
                ready = true;

                $("start").disabled = false;

                $("start").textContent = "Начать игру";

                $("status").textContent =
                    `Мир загружен • Проверок: ${diagnosticCount}`;
            }
        }

        if (playing) {
            accumulator += dt;

            const input = getInput();

            while (accumulator >= fixedStep) {
                player.physics(fixedStep, input);

                actionCooldown = Math.max(
                    0,
                    actionCooldown - fixedStep
                );

                accumulator -= fixedStep;
            }

            world.stream(
                player.position.x,
                player.position.z
            );

            player.updateCamera(dt);

            updateSelection();

            if (attackHeld) {
                performAction(false);
            } else if (placeHeld) {
                performAction(true);
            }

            updateDebug(dt);
            updateEnvironment(dt);
        } else {
            accumulator = 0;

            player.updateCamera(dt);

            updateEnvironment(0);
        }

        renderer.render(scene, camera);

        requestAnimationFrame(frame);
    }

    window.addEventListener("resize", () => {
        camera.aspect = innerWidth / innerHeight;
        camera.updateProjectionMatrix();

        renderer.setSize(innerWidth, innerHeight);

        renderer.setPixelRatio(
            Math.min(
                devicePixelRatio || 1,
                touch ? 1.35 : 1.75
            )
        );
    });

    document.addEventListener("visibilitychange", () => {
        if (document.hidden && playing) {
            pauseGame();
        }
    });

    window.addEventListener("blur", () => {
        clearInputs();
    });

    requestAnimationFrame(frame);
})();