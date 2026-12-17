// Nước nhẹ: không render thêm lần nào, chỉ một shader dùng bản đồ pháp tuyến.
// Phản chiếu bầu trời lấy từ màu nền, sương mù, mặt trời và mặt trăng của scene,
// nên tự đổi theo ngày, đêm, bình minh và hoàng hôn.

const MAX_RIPPLES = 8;
const RIPPLE_LIFE = 2.6;
const SPLASH_POOL = 3;
const SPLASH_DROPS = 90;

const vertexShader = `
    varying vec3 vWorldPosition;
    #include <fog_pars_vertex>

    void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorldPosition = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
    }
`;

const fragmentShader = `
    uniform float uTime;
    uniform float uOpacity;
    uniform float uStrength;
    uniform vec3 uDeepColor;
    uniform vec3 uShallowColor;
    uniform vec3 uSkyHorizon;
    uniform vec3 uSkyZenith;
    uniform vec3 uAmbient;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uMoonDir;
    uniform vec3 uMoonColor;
    uniform sampler2D uNormalMap;
    uniform int uRippleCount;
    uniform vec4 uRipples[${MAX_RIPPLES}];
    varying vec3 vWorldPosition;
    #include <fog_pars_fragment>

    // Lấy độ dốc từ bản đồ (đã xoay hướng để các lớp không lặp trùng nhau)
    vec2 layerSlope(vec2 p, float scale, vec2 flow, mat2 rot) {
        vec2 uv = rot * p * scale + flow * uTime;
        return (texture2D(uNormalMap, uv).xy * 2.0 - 1.0) * rot;
    }

    vec3 glint(vec3 N, vec3 V, vec3 L, vec3 lightColor) {
        vec3 H = normalize(V + L);
        float nh = max(dot(N, H), 0.0);
        float horizon = smoothstep(0.0, 0.1, L.y);
        return lightColor * (pow(nh, 800.0) * 3.5 + pow(nh, 80.0) * 0.1) * horizon;
    }

    void main() {
        vec2 p = vWorldPosition.xz;
        vec3 toCamera = cameraPosition - vWorldPosition;
        float dist = length(toCamera);
        vec3 V = toCamera / dist;

        // Ba lớp gợn nhỏ trôi theo ba hướng khác nhau
        vec2 slope = layerSlope(p, 0.050, vec2( 0.012,  0.007), mat2( 1.000, 0.000, 0.000, 1.000)) * 0.60
                   + layerSlope(p, 0.135, vec2(-0.021,  0.016), mat2( 0.800,-0.600, 0.600, 0.800)) * 0.38
                   + layerSlope(p, 0.380, vec2( 0.034, -0.041), mat2( 0.358, 0.934,-0.934, 0.358)) * 0.22;

        // Sóng lớn chậm
        float a = dot(p, vec2( 0.17, 0.09)) + uTime * 0.8;
        float b = dot(p, vec2(-0.08, 0.15)) - uTime * 0.6;
        slope += vec2( 0.17, 0.09) * cos(a) * 0.035 + vec2(-0.08, 0.15) * cos(b) * 0.035;

        // Vòng sóng lan ra khi nhân vật lội nước
        for (int i = 0; i < ${MAX_RIPPLES}; i++) {
            if (i >= uRippleCount) break;
            vec4 r = uRipples[i];
            vec2 o = p - r.xy;
            float d = length(o);
            float age = uTime - r.z;
            float x = d - age * 2.2;
            float env = exp(-x * x * 3.0) * exp(-age * 1.3) * r.w;
            slope += o / max(d, 0.001) * cos(x * 8.0) * env * 0.5;
        }

        // Ở xa thì làm phẳng dần để mặt nước không nhấp nháy
        slope *= uStrength * (1.0 - 0.6 * smoothstep(150.0, 800.0, dist));
        vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

        vec3 sunLit = uSunColor * max(uSunDir.y, 0.0) * 0.55;
        vec3 moonLit = uMoonColor * max(uMoonDir.y, 0.0) * 0.55;
        vec3 light = min(uAmbient * 0.9 + sunLit + moonLit, vec3(1.35));

        vec3 color;
        float alpha;
        if (cameraPosition.y < vWorldPosition.y) {
            // Nhìn từ dưới nước lên: màu xanh tối, hơi sáng ở rìa
            float nv = clamp(dot(-N, V), 0.0, 1.0);
            color = mix(uDeepColor * 0.9, uShallowColor * 0.8, 0.25 + 0.5 * nv) * light;
            alpha = 0.9;
        } else {
            float nv = clamp(dot(N, V), 0.0, 1.0);
            float fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0);

            // Phản chiếu bầu trời: chân trời lấy màu sương mù, đỉnh trời lấy màu nền
            vec3 R = reflect(-V, N);
            R.y = abs(R.y);
            vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(clamp(R.y, 0.0, 1.0), 0.45));

            // Thân nước: chỗ dốc nhiều thì sáng hơn một chút
            float crest = clamp(length(slope) * 4.0, 0.0, 1.0);
            vec3 body = mix(uDeepColor, uShallowColor, 0.28 + 0.45 * crest + 0.2 * (1.0 - nv)) * light;

            color = mix(body, sky, fresnel);
            vec3 spec = glint(N, V, uSunDir, uSunColor) + glint(N, V, uMoonDir, uMoonColor);
            color += spec;
            alpha = clamp(mix(uOpacity, 1.0, fresnel) + dot(spec, vec3(0.33)) * 0.5, 0.0, 1.0);
        }

        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
    }
`;

// Tạo bản đồ độ dốc có thể lát gạch liên tục (chạy một lần lúc khởi động)
function generateNormalData(size) {
    let seed = 20240611;
    const rand = () => {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const octaves = [
        { cells: 4, amp: 1.0, ridged: false },
        { cells: 8, amp: 0.55, ridged: true },
        { cells: 16, amp: 0.3, ridged: true },
        { cells: 32, amp: 0.16, ridged: false },
        { cells: 64, amp: 0.08, ridged: false }
    ];
    const height = new Float32Array(size * size);
    for (const octave of octaves) {
        const n = octave.cells;
        const lattice = new Float32Array(n * n);
        for (let i = 0; i < lattice.length; i++) lattice[i] = rand();
        for (let y = 0; y < size; y++) {
            const fy = y / size * n;
            const y0 = Math.floor(fy);
            const y1 = (y0 + 1) % n;
            const ty = fy - y0;
            const sy = ty * ty * (3 - 2 * ty);
            for (let x = 0; x < size; x++) {
                const fx = x / size * n;
                const x0 = Math.floor(fx);
                const x1 = (x0 + 1) % n;
                const tx = fx - x0;
                const sx = tx * tx * (3 - 2 * tx);
                const top = lattice[y0 * n + x0] + (lattice[y0 * n + x1] - lattice[y0 * n + x0]) * sx;
                const bottom = lattice[y1 * n + x0] + (lattice[y1 * n + x1] - lattice[y1 * n + x0]) * sx;
                let v = top + (bottom - top) * sy;
                if (octave.ridged) {
                    const k = 2 * v - 1;
                    v = 1 - Math.sqrt(k * k + 0.04);
                }
                height[y * size + x] += v * octave.amp;
            }
        }
    }
    const slopeX = new Float32Array(size * size);
    const slopeY = new Float32Array(size * size);
    let maxSlope = 0;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const l = height[y * size + (x + size - 1) % size];
            const r = height[y * size + (x + 1) % size];
            const u = height[((y + size - 1) % size) * size + x];
            const d = height[((y + 1) % size) * size + x];
            const i = y * size + x;
            slopeX[i] = r - l;
            slopeY[i] = d - u;
            maxSlope = Math.max(maxSlope, Math.abs(slopeX[i]), Math.abs(slopeY[i]));
        }
    }
    const scale = 1 / (maxSlope * 0.55);
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
        data[i * 4] = Math.round((Math.max(-1, Math.min(1, slopeX[i] * scale)) * 0.5 + 0.5) * 255);
        data[i * 4 + 1] = Math.round((Math.max(-1, Math.min(1, slopeY[i] * scale)) * 0.5 + 0.5) * 255);
        data[i * 4 + 2] = 255;
        data[i * 4 + 3] = 255;
    }
    return data;
}

export function createWaterAnimationSystem(THREE, scene) {
    const surfaces = [];
    const previousWaterState = { value: false };
    let lastSurface = null;

    // Màu và ánh sáng dùng chung cho mọi mặt nước (cập nhật một lần mỗi khung hình)
    const shared = {
        uTime: { value: 0 },
        uSkyHorizon: { value: new THREE.Color(0x95c8e2) },
        uSkyZenith: { value: new THREE.Color(0x95c8e2) },
        uAmbient: { value: new THREE.Color(0.6, 0.6, 0.6) },
        uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
        uSunColor: { value: new THREE.Color(0, 0, 0) },
        uMoonDir: { value: new THREE.Vector3(-0.4, 0.8, -0.3).normalize() },
        uMoonColor: { value: new THREE.Color(0, 0, 0) },
        uRipples: { value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4()) },
        uRippleCount: { value: 0 },
        uNormalMap: { value: null }
    };

    function getNormalMap() {
        if (!shared.uNormalMap.value) {
            const size = 256;
            const texture = new THREE.DataTexture(generateNormalData(size), size, size, THREE.RGBAFormat);
            texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
            texture.magFilter = THREE.LinearFilter;
            texture.minFilter = THREE.LinearMipmapLinearFilter;
            texture.generateMipmaps = true;
            texture.anisotropy = 8;
            texture.needsUpdate = true;
            shared.uNormalMap.value = texture;
        }
        return shared.uNormalMap.value;
    }

    function registerSurface(mesh, options = {}) {
        if (!mesh || !mesh.geometry) return;
        const previousMaterial = mesh.material;
        // Màu truyền vào thường là xanh dương rất sáng; hạ xuống để ra màu nước thật
        const base = new THREE.Color(options.color ?? 0x1a5f8a);
        const deep = options.deepColor !== undefined
            ? new THREE.Color(options.deepColor)
            : base.clone().multiplyScalar(0.3).lerp(new THREE.Color(0x03222e), 0.3);
        const shallow = options.shallowColor !== undefined
            ? new THREE.Color(options.shallowColor)
            : base.clone().lerp(new THREE.Color(0x3aa6b0), 0.4).multiplyScalar(0.75);
        const material = new THREE.ShaderMaterial({
            uniforms: {
                ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
                ...shared,
                uNormalMap: { value: getNormalMap() },
                uOpacity: { value: Number.isFinite(options.opacity) ? options.opacity : 0.9 },
                uStrength: { value: options.strength ?? 0.5 },
                uDeepColor: { value: deep },
                uShallowColor: { value: shallow }
            },
            vertexShader,
            fragmentShader,
            fog: true,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide
        });
        mesh.material = material;
        mesh.renderOrder = 2;
        mesh.receiveShadow = false;
        if (previousMaterial) {
            if (Array.isArray(previousMaterial)) previousMaterial.forEach(item => item.dispose());
            else previousMaterial.dispose();
        }
        surfaces.push({ mesh, material, region: options.region || null });
    }

    function insideRegion(position, region) {
        if (!region) return false;
        if (region.type === 'rect') return Math.abs(position.x - region.x) <= region.width / 2 && Math.abs(position.z - region.z) <= region.depth / 2;
        if (region.type === 'circle') return Math.hypot(position.x - region.x, position.z - region.z) <= region.radius;
        return false;
    }

    // Vòng sóng: x, z, thời điểm bắt đầu, độ mạnh
    const rippleStore = Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(0, 0, -100, 0));
    let rippleIndex = 0;
    let lastRippleTime = -10;
    const lastRipplePosition = new THREE.Vector2(Infinity, Infinity);

    function addRipple(x, z, strength, time) {
        rippleStore[rippleIndex].set(x, z, time, strength);
        rippleIndex = (rippleIndex + 1) % MAX_RIPPLES;
    }

    function packRipples(time) {
        let count = 0;
        for (const ripple of rippleStore) {
            if (time - ripple.z < RIPPLE_LIFE && ripple.w > 0) shared.uRipples.value[count++].copy(ripple);
        }
        shared.uRippleCount.value = count;
    }

    // Nước bắn: dùng lại vài bộ hạt, không tạo mới mỗi lần
    const dropCanvas = document.createElement('canvas');
    dropCanvas.width = dropCanvas.height = 32;
    const dropContext = dropCanvas.getContext('2d');
    const dropGradient = dropContext.createRadialGradient(16, 16, 0, 16, 16, 16);
    dropGradient.addColorStop(0, 'rgba(255,255,255,1)');
    dropGradient.addColorStop(1, 'rgba(255,255,255,0)');
    dropContext.fillStyle = dropGradient;
    dropContext.fillRect(0, 0, 32, 32);
    const dropTexture = new THREE.CanvasTexture(dropCanvas);

    const splashes = Array.from({ length: SPLASH_POOL }, () => {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPLASH_DROPS * 3), 3));
        const material = new THREE.PointsMaterial({
            color: 0xe6f6ff, size: 0.12, map: dropTexture,
            transparent: true, opacity: 0.9, depthWrite: false
        });
        const object = new THREE.Points(geometry, material);
        object.frustumCulled = false;
        object.visible = false;
        object.renderOrder = 3;
        scene.add(object);
        return {
            object, started: -100, active: false, count: 0,
            origin: new Float32Array(SPLASH_DROPS * 3),
            velocity: new Float32Array(SPLASH_DROPS * 3)
        };
    });

    function createSplash(position, level, entering, time) {
        let splash = splashes.find(item => !item.active);
        if (!splash) splash = splashes.reduce((oldest, item) => item.started < oldest.started ? item : oldest);
        splash.active = true;
        splash.started = time;
        splash.count = entering ? SPLASH_DROPS : Math.floor(SPLASH_DROPS * 0.45);
        for (let i = 0; i < splash.count; i++) {
            const angle = Math.random() * Math.PI * 2;
            const radius = Math.random() * 0.5;
            const outward = 0.4 + Math.random() * 1.8;
            splash.origin.set([Math.cos(angle) * radius, 0, Math.sin(angle) * radius], i * 3);
            splash.velocity.set([
                Math.cos(angle) * outward,
                (entering ? 2 : 1.2) + Math.random() * (entering ? 3.5 : 1.8),
                Math.sin(angle) * outward
            ], i * 3);
        }
        splash.object.geometry.setDrawRange(0, splash.count);
        splash.object.position.set(position.x, level, position.z);
        splash.object.material.opacity = 0.9;
        splash.object.visible = true;
    }

    function updateSplashes(time) {
        for (const splash of splashes) {
            if (!splash.active) continue;
            const age = time - splash.started;
            if (age >= 1.2) {
                splash.active = false;
                splash.object.visible = false;
                continue;
            }
            const attribute = splash.object.geometry.attributes.position;
            for (let i = 0; i < splash.count; i++) {
                const j = i * 3;
                attribute.array[j] = splash.origin[j] + splash.velocity[j] * age;
                attribute.array[j + 1] = Math.max(splash.velocity[j + 1] * age - 4.9 * age * age, -0.1);
                attribute.array[j + 2] = splash.origin[j + 2] + splash.velocity[j + 2] * age;
            }
            attribute.needsUpdate = true;
            splash.object.material.opacity = 0.9 * (1 - age / 1.2);
        }
    }

    function updatePlayerHeight(playerPosition, groundHeight, onStair = false) {
        const submerged = surfaces.some(s => s.region && s.region.submerge && insideRegion(playerPosition, s.region));
        const targetHeight = submerged ? -2.2 : groundHeight;
        if (onStair) playerPosition.y = targetHeight;
        else playerPosition.y += (targetHeight - playerPosition.y) * 0.16;
        return submerged;
    }

    // Tìm đèn của scene (mặt trời, mặt trăng, đèn môi trường) vài giây một lần
    const lights = { ambient: null, directional: [] };
    let lastLightScan = -Infinity;
    const tmpA = new THREE.Vector3();
    const tmpB = new THREE.Vector3();

    function scanLights(time) {
        const stale = lights.ambient && !lights.ambient.parent;
        if (!stale && time - lastLightScan < 3) return;
        lastLightScan = time;
        lights.ambient = null;
        lights.directional.length = 0;
        for (const object of scene.children) {
            if (object.isAmbientLight && !lights.ambient) lights.ambient = object;
            else if (object.isDirectionalLight && lights.directional.length < 2) lights.directional.push(object);
        }
    }

    function applyDirectional(light, directionUniform, colorUniform) {
        if (!light) {
            colorUniform.setRGB(0, 0, 0);
            return;
        }
        light.getWorldPosition(tmpA);
        if (light.target) light.target.getWorldPosition(tmpB); else tmpB.set(0, 0, 0);
        directionUniform.copy(tmpA).sub(tmpB).normalize();
        colorUniform.copy(light.color).multiplyScalar(light.intensity);
    }

    function updateEnvironment(time) {
        scanLights(time);
        const background = scene.background && scene.background.isColor ? scene.background : null;
        const fogColor = scene.fog ? scene.fog.color : background;
        if (fogColor) shared.uSkyHorizon.value.copy(fogColor);
        if (background) shared.uSkyZenith.value.copy(background);
        else if (fogColor) shared.uSkyZenith.value.copy(fogColor);
        if (lights.ambient) shared.uAmbient.value.copy(lights.ambient.color).multiplyScalar(lights.ambient.intensity);
        applyDirectional(lights.directional[0], shared.uSunDir.value, shared.uSunColor.value);
        applyDirectional(lights.directional[1], shared.uMoonDir.value, shared.uMoonColor.value);
    }

    const surfacePosition = new THREE.Vector3();

    function update(timeSeconds, playerPosition) {
        const time = Number.isFinite(timeSeconds) ? timeSeconds : performance.now() * 0.001;
        shared.uTime.value = time;
        updateEnvironment(time);

        if (playerPosition) {
            const surface = surfaces.find(s => insideRegion(playerPosition, s.region));
            const inWater = Boolean(surface);
            if (surface) lastSurface = surface;
            if (inWater !== previousWaterState.value) {
                const level = lastSurface ? lastSurface.mesh.getWorldPosition(surfacePosition).y : 0;
                createSplash(playerPosition, level, inWater, time);
                addRipple(playerPosition.x, playerPosition.z, inWater ? 1.2 : 0.7, time);
                lastRippleTime = time;
                lastRipplePosition.set(playerPosition.x, playerPosition.z);
            } else if (inWater && time - lastRippleTime > 0.25
                && Math.hypot(playerPosition.x - lastRipplePosition.x, playerPosition.z - lastRipplePosition.y) > 0.6) {
                addRipple(playerPosition.x, playerPosition.z, 0.5, time);
                lastRippleTime = time;
                lastRipplePosition.set(playerPosition.x, playerPosition.z);
            }
            previousWaterState.value = inWater;
        }

        packRipples(time);
        updateSplashes(time);
    }

    function dispose() {
        if (shared.uNormalMap.value) shared.uNormalMap.value.dispose();
        dropTexture.dispose();
        for (const splash of splashes) {
            scene.remove(splash.object);
            splash.object.geometry.dispose();
            splash.object.material.dispose();
        }
        for (const surface of surfaces) surface.material.dispose();
    }

    return { registerSurface, update, updatePlayerHeight, dispose };
}
