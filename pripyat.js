export function createPripyatDistrict({ THREE, scene, interactables, addBoxCollider, createSignTexture }) {
    // ======================================================================
    // 0. NỀN TẢNG: RNG, cache, helper dựng hình
    // ======================================================================
    let _seed = 19860426; // 26/04/1986
    const rnd = () => {
        _seed = (_seed + 0x6d2b79f5) | 0;
        let t = Math.imul(_seed ^ (_seed >>> 15), 1 | _seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const rr = (a, b) => a + rnd() * (b - a);
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

    const IX = [-2100, -1875, -1650, -1425, -1200]; // đại lộ Bắc-Nam
    const IZ = [1130, 1335, 1540, 1745, 1950]; // phố Đông-Tây
    const PLAZA = { x: -1650, z: 1675, w: 170, d: 190 };

    // Vùng đã chiếm chỗ (để cây cối không mọc xuyên công trình)
    const reserved = [];
    const reserve = (cx, cz, w, d, pad = 6) => reserved.push([cx, cz, w / 2 + pad, d / 2 + pad]);

    const geoCache = new Map();
    const boxGeo = (w, h, d) => {
        const k = `b${w}|${h}|${d}`;
        let g = geoCache.get(k);
        if (!g) {
            g = new THREE.BoxGeometry(w, h, d);
            geoCache.set(k, g);
        }
        return g;
    };
    const cylGeo = (rt, rb, h, seg) => {
        const k = `c${rt}|${rb}|${h}|${seg}`;
        let g = geoCache.get(k);
        if (!g) {
            g = new THREE.CylinderGeometry(rt, rb, h, seg);
            geoCache.set(k, g);
        }
        return g;
    };
    const matCache = new Map();
    const stdMat = (color, o = {}) => {
        const k = color + JSON.stringify(o);
        let m = matCache.get(k);
        if (!m) {
            m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o });
            matCache.set(k, m);
        }
        return m;
    };
    const box = (parent, w, h, d, m, x, y, z, ry = 0) => {
        const mesh = new THREE.Mesh(boxGeo(w, h, d), m);
        mesh.position.set(x, y, z);
        if (ry) mesh.rotation.y = ry;
        parent.add(mesh);
        return mesh;
    };
    const cyl = (parent, rt, rb, h, seg, m, x, y, z) => {
        const mesh = new THREE.Mesh(cylGeo(rt, rb, h, seg), m);
        mesh.position.set(x, y, z);
        parent.add(mesh);
        return mesh;
    };
    const newGroup = () => {
        const g = new THREE.Group();
        g.userData.staticChunk = true;
        return g;
    };

    // Danh sách vật thể lặp -> gom thành InstancedMesh ở cuối
    const L = {
        rubble: [], barrels: [], tufts: [], bushes: [], flowers: [], decals: [],
        crosswalk: [], dashH: [], dashV: [], manholes: [], potholes: [],
        lampPole: [], lampArm: [], lampHead: []
    };
    function flushInstanced(geo, mat, items, shadow = false) {
        if (!items.length) return null;
        const mesh = new THREE.InstancedMesh(geo, mat, items.length);
        const d = new THREE.Object3D();
        const col = new THREE.Color();
        items.forEach((it, i) => {
            d.position.set(it.x, it.y, it.z);
            d.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
            d.scale.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
            d.updateMatrix();
            mesh.setMatrixAt(i, d.matrix);
            if (it.c !== undefined) mesh.setColorAt(i, col.setHex(it.c));
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        scene.add(mesh);
        return mesh;
    }

    // ======================================================================
    // 1. TEXTURE (canvas)
    // ======================================================================
    function canvasTex(w, h, draw) {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        draw(canvas.getContext('2d'), w, h);
        const t = new THREE.CanvasTexture(canvas);
        t.colorSpace = THREE.SRGBColorSpace;
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = 4;
        return t;
    }
    function speckle(ctx, w, h, n, colors, size = 2) {
        for (let i = 0; i < n; i++) {
            ctx.fillStyle = pick(colors);
            ctx.fillRect(rnd() * w, rnd() * h, rr(1, size), rr(1, size));
        }
    }
    function fitFont(ctx, text, weight, family, size, maxW) {
        let s = size;
        do {
            ctx.font = `${weight} ${s}px ${family}`;
            if (ctx.measureText(text).width <= maxW) break;
            s -= 2;
        } while (s > 14);
        return s;
    }
    function tiledPlane(w, d, tile) {
        const g = new THREE.PlaneGeometry(w, d);
        g.rotateX(-Math.PI / 2);
        const uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * d) / tile);
        return g;
    }

    // Bê tông tấm lớn: khe ghép, vệt gỉ, vết ố
    const concreteTexCache = {};
    function concreteTexture(i) {
        const k = i % 4;
        if (concreteTexCache[k]) return concreteTexCache[k];
        const bases = ['#82857b', '#747872', '#918d80', '#686e6f'];
        const t = canvasTex(256, 256, (ctx, w, h) => {
            ctx.fillStyle = bases[k];
            ctx.fillRect(0, 0, w, h);
            speckle(ctx, w, h, 1100, ['rgba(0,0,0,0.10)', 'rgba(255,255,255,0.06)', 'rgba(60,50,35,0.12)'], 3);
            for (let s = 0; s < 9; s++) {
                const gx = rnd() * w;
                const g = ctx.createLinearGradient(0, 0, 0, 140);
                g.addColorStop(0, 'rgba(92,58,32,0.34)');
                g.addColorStop(1, 'rgba(92,58,32,0)');
                ctx.save();
                ctx.translate(gx, rnd() * 120);
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, rr(2, 6), rr(60, 140));
                ctx.restore();
            }
            ctx.strokeStyle = 'rgba(25,27,25,0.55)';
            ctx.lineWidth = 3;
            ctx.strokeRect(0, 0, w, h);
            ctx.beginPath();
            ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h);
            ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2);
            ctx.stroke();
        });
        concreteTexCache[k] = t;
        return t;
    }
    const concreteMatCache = new Map();
    function concreteMat(i, a, b) {
        const rx = Math.max(1, Math.round(a / 8));
        const ry = Math.max(1, Math.round(b / 8));
        const k = `${i % 4}|${rx}|${ry}`;
        let m = concreteMatCache.get(k);
        if (!m) {
            const t = concreteTexture(i).clone();
            t.needsUpdate = true;
            t.wrapS = t.wrapT = THREE.RepeatWrapping;
            t.colorSpace = THREE.SRGBColorSpace;
            t.repeat.set(rx, ry);
            m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.96 });
            concreteMatCache.set(k, m);
        }
        return m;
    }

    function asphaltTexture(vertical) {
        return canvasTex(256, 256, (ctx, w, h) => {
            ctx.fillStyle = '#292c2a';
            ctx.fillRect(0, 0, w, h);
            speckle(ctx, w, h, 1800, ['rgba(255,255,255,0.05)', 'rgba(0,0,0,0.18)', 'rgba(120,115,100,0.10)'], 3);
            for (let i = 0; i < 4; i++) {
                ctx.fillStyle = 'rgba(15,16,15,0.35)';
                ctx.fillRect(rnd() * w, rnd() * h, rr(20, 70), rr(14, 40));
            }
            ctx.lineWidth = 1.3;
            for (let i = 0; i < 8; i++) {
                let x = rnd() * w;
                let y = rnd() * h;
                ctx.strokeStyle = 'rgba(8,8,8,0.75)';
                ctx.beginPath();
                ctx.moveTo(x, y);
                for (let k = 0; k < 6; k++) {
                    x += rr(-22, 22);
                    y += rr(-22, 22);
                    ctx.lineTo(x, y);
                }
                ctx.stroke();
                ctx.strokeStyle = 'rgba(74,98,52,0.5)';
                ctx.stroke();
            }
            ctx.fillStyle = 'rgba(190,186,165,0.5)';
            if (!vertical) {
                ctx.fillRect(0, 6, w, 3);
                ctx.fillRect(0, h - 9, w, 3);
            } else {
                ctx.fillRect(6, 0, 3, h);
                ctx.fillRect(w - 9, 0, 3, h);
            }
        });
    }

    function pavingTexture() {
        return canvasTex(128, 128, (ctx, w, h) => {
            ctx.fillStyle = '#7b7e75';
            ctx.fillRect(0, 0, w, h);
            speckle(ctx, w, h, 500, ['rgba(0,0,0,0.12)', 'rgba(255,255,255,0.07)'], 2);
            ctx.strokeStyle = 'rgba(20,22,20,0.6)';
            ctx.lineWidth = 2;
            ctx.strokeRect(0, 0, w, h);
            ctx.beginPath();
            ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h);
            ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(70,96,50,0.6)';
            for (let i = 0; i < 10; i++) {
                const gx = rnd() * w;
                ctx.beginPath();
                ctx.moveTo(gx, h / 2 + rr(-3, 3));
                ctx.lineTo(gx + rr(-4, 4), h / 2 + rr(-7, 7));
                ctx.stroke();
            }
        });
    }

    // Tranh ghép tường Cung Văn hóa (giữ nguyên thiết kế gốc)
    function makeSovietMosaicTexture() {
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 192;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = '#2d3b42';
        ctx.fillRect(0, 0, 512, 192);

        ctx.save();
        ctx.translate(110, 96);
        for (let i = 0; i < 16; i++) {
            ctx.rotate(Math.PI / 8);
            ctx.fillStyle = i % 2 === 0 ? '#b83c2b' : '#d69d36';
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(140, -10);
            ctx.lineTo(140, 10);
            ctx.closePath();
            ctx.fill();
        }
        ctx.strokeStyle = '#e8dec3';
        ctx.lineWidth = 4;
        for (let r = 0; r < 3; r++) {
            ctx.save();
            ctx.rotate((r * Math.PI) / 3);
            ctx.beginPath();
            ctx.ellipse(0, 0, 56, 20, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }
        ctx.fillStyle = '#f2e6c9';
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = '#e6dec8';
        ctx.font = 'bold 28px serif';
        ctx.textAlign = 'left';
        ctx.fillText('МИРНЫЙ АТОМ', 235, 78);
        ctx.font = 'bold 20px sans-serif';
        ctx.fillStyle = '#d69d36';
        ctx.fillText('ДВОРЕЦ КУЛЬТУРЫ «ЭНЕРГЕТИК»', 235, 116);
        ctx.font = '15px monospace';
        ctx.fillStyle = '#9aa8a6';
        ctx.fillText('г. ПРИПЯТЬ • УССР', 235, 146);

        ctx.strokeStyle = 'rgba(20, 24, 22, 0.35)';
        ctx.lineWidth = 1;
        for (let x = 0; x < 512; x += 16) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, 192);
            ctx.stroke();
        }
        for (let y = 0; y < 192; y += 16) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(512, y);
            ctx.stroke();
        }
        speckle(ctx, 512, 192, 500, ['rgba(0,0,0,0.12)', 'rgba(255,255,255,0.05)'], 3);

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    // Tranh tường trên đầu hồi các khu chung cư
    function makeMuralTexture(variant) {
        return canvasTex(512, 256, (ctx, w, h) => {
            ctx.fillStyle = ['#2d3b42', '#3a2f2a', '#27403c'][variant % 3];
            ctx.fillRect(0, 0, w, h);
            ctx.save();
            ctx.translate(120, 170);
            for (let i = 0; i < 18; i++) {
                ctx.rotate(Math.PI / 9);
                ctx.fillStyle = i % 2 ? '#b83c2b' : '#d69d36';
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.lineTo(230, -14);
                ctx.lineTo(230, 14);
                ctx.closePath();
                ctx.fill();
            }
            ctx.restore();
            ctx.strokeStyle = '#e8dec3';
            ctx.fillStyle = '#e8dec3';
            ctx.lineWidth = 5;
            ctx.save();
            ctx.translate(370, 128);
            const v = variant % 3;
            if (v === 0) {
                for (let r = 0; r < 3; r++) {
                    ctx.save();
                    ctx.rotate((r * Math.PI) / 3);
                    ctx.beginPath();
                    ctx.ellipse(0, 0, 84, 30, 0, 0, Math.PI * 2);
                    ctx.stroke();
                    ctx.restore();
                }
                ctx.beginPath();
                ctx.arc(0, 0, 14, 0, Math.PI * 2);
                ctx.fill();
            } else if (v === 1) {
                for (let i = 0; i < 12; i++) {
                    ctx.rotate(Math.PI / 6);
                    ctx.fillRect(-9, -90, 18, 28);
                }
                ctx.lineWidth = 14;
                ctx.beginPath();
                ctx.arc(0, 0, 66, 0, Math.PI * 2);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(0, 0, 22, 0, Math.PI * 2);
                ctx.fill();
            } else {
                for (let i = -3; i <= 3; i++) {
                    ctx.beginPath();
                    ctx.moveTo(i * 12, 90);
                    ctx.lineTo(i * 26, -50);
                    ctx.stroke();
                    for (let k = 0; k < 4; k++) {
                        ctx.beginPath();
                        ctx.ellipse(i * 26, -50 - k * 18, 6, 14, i * 0.15, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
            }
            ctx.restore();
            ctx.strokeStyle = 'rgba(20,24,22,0.4)';
            ctx.lineWidth = 1;
            for (let x = 0; x < w; x += 12) {
                ctx.beginPath();
                ctx.moveTo(x, 0);
                ctx.lineTo(x, h);
                ctx.stroke();
            }
            for (let y = 0; y < h; y += 12) {
                ctx.beginPath();
                ctx.moveTo(0, y);
                ctx.lineTo(w, y);
                ctx.stroke();
            }
            speckle(ctx, w, h, 700, ['rgba(0,0,0,0.15)', 'rgba(255,255,255,0.06)'], 3);
        });
    }

    // Biển cảnh báo phóng xạ & vùng cấm (giữ nguyên thiết kế gốc)
    function makeWarningSignTexture(type = 'radiation') {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext('2d');

        if (type === 'radiation') {
            ctx.fillStyle = '#d4ae2a';
            ctx.fillRect(0, 0, 256, 256);
            ctx.strokeStyle = '#181917';
            ctx.lineWidth = 14;
            ctx.beginPath();
            ctx.moveTo(128, 22);
            ctx.lineTo(234, 196);
            ctx.lineTo(22, 196);
            ctx.closePath();
            ctx.stroke();
            ctx.save();
            ctx.translate(128, 134);
            ctx.fillStyle = '#181917';
            for (let i = 0; i < 3; i++) {
                ctx.save();
                ctx.rotate((i * Math.PI * 2) / 3 - Math.PI / 2);
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.arc(0, 0, 44, -0.38, 0.38);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            }
            ctx.beginPath();
            ctx.arc(0, 0, 11, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#d4ae2a';
            ctx.beginPath();
            ctx.arc(0, 0, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            ctx.fillStyle = '#181917';
            ctx.font = 'bold 23px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('ОПАСНО! РАДИАЦИЯ', 128, 236);
        } else {
            ctx.fillStyle = '#dfd9c7';
            ctx.fillRect(0, 0, 256, 256);
            ctx.strokeStyle = '#9e2a22';
            ctx.lineWidth = 16;
            ctx.strokeRect(10, 10, 236, 236);
            ctx.fillStyle = '#9e2a22';
            ctx.fillRect(26, 26, 204, 52);
            ctx.fillStyle = '#f2ede0';
            ctx.font = 'bold 30px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('СТОП!', 128, 63);
            ctx.fillStyle = '#1d211f';
            ctx.font = 'bold 22px sans-serif';
            ctx.fillText('ЗАПРЕТНАЯ ЗОНА', 128, 122);
            ctx.font = 'bold 18px sans-serif';
            ctx.fillText('ВЪЕЗД И ВХОД', 128, 156);
            ctx.fillText('ЗАПРЕЩЕНЫ', 128, 184);
            ctx.font = '15px monospace';
            ctx.fillStyle = '#5a5e58';
            ctx.fillText('ЗОНА ОТЧУЖДЕНИЯ 30 КМ', 128, 222);
        }
        ctx.fillStyle = 'rgba(72, 52, 34, 0.22)';
        ctx.fillRect(0, 0, 256, 18);
        ctx.fillRect(14, 210, 48, 32);
        speckle(ctx, 256, 256, 300, ['rgba(60,40,20,0.2)'], 3);

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    // Biển khẩu hiệu 1024x160 (tự co chữ vừa khung, có vết ố)
    function makeRooftopSloganTexture(text, bgColor = '#7e241d', fgColor = '#ece3cc') {
        const canvas = document.createElement('canvas');
        canvas.width = 1024;
        canvas.height = 160;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, 1024, 160);
        ctx.strokeStyle = fgColor;
        ctx.lineWidth = 8;
        ctx.strokeRect(8, 8, 1008, 144);

        ctx.fillStyle = fgColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        fitFont(ctx, text, 'bold', 'serif', 66, 940);
        ctx.fillText(text, 512, 84);

        for (let i = 0; i < 14; i++) {
            const g = ctx.createLinearGradient(0, 0, 0, 120);
            g.addColorStop(0, 'rgba(40,28,18,0.30)');
            g.addColorStop(1, 'rgba(40,28,18,0)');
            ctx.save();
            ctx.translate(rnd() * 1024, 0);
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, rr(3, 10), rr(40, 120));
            ctx.restore();
        }
        speckle(ctx, 1024, 160, 400, ['rgba(0,0,0,0.12)'], 3);

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    function makeHouseNumberTexture(street, n) {
        return canvasTex(256, 96, (ctx, w, h) => {
            ctx.fillStyle = '#26405a';
            ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = '#e6e2cf';
            ctx.lineWidth = 4;
            ctx.strokeRect(4, 4, w - 8, h - 8);
            ctx.fillStyle = '#e6e2cf';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            fitFont(ctx, street, 'bold', 'sans-serif', 22, 230);
            ctx.fillText(street, w / 2, 30);
            ctx.font = 'bold 40px sans-serif';
            ctx.fillText(String(n), w / 2, 68);
            speckle(ctx, w, h, 120, ['rgba(0,0,0,0.25)'], 2);
        });
    }

    function makeRedCrossTexture() {
        return canvasTex(128, 128, (ctx, w, h) => {
            ctx.fillStyle = '#e4e1d4';
            ctx.fillRect(0, 0, w, h);
            ctx.fillStyle = '#a02a22';
            ctx.fillRect(48, 16, 32, 96);
            ctx.fillRect(16, 48, 96, 32);
            speckle(ctx, w, h, 200, ['rgba(0,0,0,0.15)'], 2);
        });
    }

    function makeBusStopTexture() {
        return canvasTex(256, 96, (ctx, w, h) => {
            ctx.fillStyle = '#2f5a73';
            ctx.fillRect(0, 0, w, h);
            for (let i = 0; i < 8; i++) {
                ctx.fillStyle = i % 2 ? '#d69d36' : '#b83c2b';
                ctx.fillRect(i * 32, 60, 32, 36);
            }
            ctx.fillStyle = '#e6e2cf';
            ctx.font = 'bold 30px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('АВТОБУС', w / 2, 40);
            speckle(ctx, w, h, 200, ['rgba(0,0,0,0.2)'], 2);
        });
    }

    function starGeometry(r, depth) {
        const s = new THREE.Shape();
        for (let i = 0; i < 10; i++) {
            const a = Math.PI / 2 + (i * Math.PI) / 5;
            const rad = i % 2 === 0 ? r : r * 0.42;
            const px = Math.cos(a) * rad;
            const py = Math.sin(a) * rad;
            if (i === 0) s.moveTo(px, py);
            else s.lineTo(px, py);
        }
        s.closePath();
        return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
    }

    function signBoard(parent, text, bg, fg, W, x, y, z, ry = 0) {
        const tex = makeRooftopSloganTexture(text, bg, fg);
        const m = new THREE.Mesh(boxGeo(W, W / 6.4, 0.5), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }));
        m.position.set(x, y, z);
        m.rotation.y = ry;
        parent.add(m);
        return m;
    }

    // ======================================================================
    // 2. HỆ CỬA SỔ DÙNG CHUNG (InstancedMesh: kính nguyên / kính vỡ / bệ cửa)
    // ======================================================================
    function facadeWindows(group, w, h, d, floors, seed, o = {}) {
        const sides = o.sides || ['f', 'b', 'r', 'l'];
        const y0 = o.y0 ?? 2.1;
        const fh = o.fh ?? h / floors;
        const sp = o.spacing ?? 3.4;
        const gw = o.winW ?? 1.15;
        const gh = o.winH ?? 1.35;
        const broke = o.brokenRate ?? 2;
        const skip = o.skip;
        const countZ = Math.max(2, Math.floor(w / sp));
        const countX = Math.max(2, Math.floor(d / sp));
        const maxWin = (countZ * 2 + countX * 2) * floors;

        const geo = new THREE.PlaneGeometry(gw, gh);
        const intact = new THREE.InstancedMesh(geo, stdMat(0x2c4347, { roughness: 0.3, metalness: 0.2 }), maxWin);
        const broken = new THREE.InstancedMesh(geo, stdMat(0x111515, { roughness: 1 }), maxWin);
        const sill = new THREE.InstancedMesh(boxGeo(gw + 0.4, 0.14, 0.3), stdMat(0x5a5e58, { roughness: 0.95 }), maxWin);
        const dm = new THREE.Object3D();
        let ni = 0;
        let nb = 0;
        let ns = 0;
        const place = (px, py, pz, ry, isBroken) => {
            dm.position.set(px, py, pz);
            dm.rotation.set(0, ry, 0);
            dm.updateMatrix();
            if (isBroken) broken.setMatrixAt(nb++, dm.matrix);
            else intact.setMatrixAt(ni++, dm.matrix);
            dm.position.set(px + Math.sin(ry) * 0.12, py - gh / 2 - 0.05, pz + Math.cos(ry) * 0.12);
            dm.updateMatrix();
            sill.setMatrixAt(ns++, dm.matrix);
        };

        for (let fl = 0; fl < floors; fl++) {
            const y = y0 + fl * fh;
            for (let s = 0; s < 2; s++) {
                const key = s === 0 ? 'f' : 'b';
                if (!sides.includes(key)) continue;
                for (let i = 0; i < countZ; i++) {
                    const wx = -w / 2 + (i + 0.5) * (w / countZ);
                    if (skip && skip(key, wx, fl)) continue;
                    place(wx, y, s === 0 ? d / 2 + 0.02 : -d / 2 - 0.02, s === 0 ? 0 : Math.PI, (seed + fl * 7 + i * 3 + s) % 5 < broke);
                }
            }
            for (let s = 0; s < 2; s++) {
                const key = s === 0 ? 'r' : 'l';
                if (!sides.includes(key)) continue;
                for (let i = 0; i < countX; i++) {
                    const wz = -d / 2 + (i + 0.5) * (d / countX);
                    if (skip && skip(key, wz, fl)) continue;
                    place(s === 0 ? w / 2 + 0.02 : -w / 2 - 0.02, y, wz, s === 0 ? Math.PI / 2 : -Math.PI / 2, (seed + fl * 5 + i * 2 + s) % 5 < broke);
                }
            }
        }
        intact.count = ni;
        broken.count = nb;
        sill.count = ns;
        intact.instanceMatrix.needsUpdate = true;
        broken.instanceMatrix.needsUpdate = true;
        sill.instanceMatrix.needsUpdate = true;
        group.add(intact, broken, sill);
    }

    function scatterRubble(x, z, w, d, n = 7) {
        for (let i = 0; i < n; i++) {
            const side = pick([-1, 1]);
            L.rubble.push({
                x: x + rr(-w / 2 - 3, w / 2 + 3),
                y: 0.3,
                z: z + side * (d / 2 + rr(1.5, 6)),
                sx: rr(0.6, 2.4), sy: rr(0.4, 1.0), sz: rr(0.6, 2.0),
                ry: rr(0, 3), c: pick([0x6f726a, 0x7a7d74, 0x5d6059, 0x84837a])
            });
        }
    }

    // ======================================================================
    // 3. CHUNG CƯ TẤM LỚN KIỂU LIÊN XÔ
    // ======================================================================
    const STREETS = ['ПР. ЛЕНИНА', 'УЛ. КУРЧАТОВА', 'УЛ. ДРУЖБЫ НАРОДОВ', 'УЛ. СТРОИТЕЛЕЙ', 'ПР. ЭНТУЗИАСТОВ', 'УЛ. ГАГАРИНА'];

    function makePripyatBuilding(x, z, w, h, d, floors, seed, rooftopSlogan = null) {
        const group = newGroup();
        const fh = h / floors;
        const dkMat = stdMat(0x3a3d39, { roughness: 1 });
        const trimMat = stdMat(0x525753, { roughness: 0.95 });
        const dark = stdMat(0x262d2d, { roughness: 1 });
        const glassBroken = stdMat(0x111515, { roughness: 1 });

        const main = new THREE.Mesh(boxGeo(w, h, d), [
            concreteMat(seed, d, h), concreteMat(seed, d, h), dkMat, dkMat, concreteMat(seed, w, h), concreteMat(seed, w, h)
        ]);
        main.position.y = h / 2;
        main.castShadow = true;
        main.receiveShadow = true;
        group.add(main);

        // Chân tường + rêu phủ
        box(group, w + 0.3, 1.2, d + 0.3, stdMat(0x4a4d48), 0, 0.6, 0);
        box(group, w + 0.42, 0.7, d + 0.42, stdMat(0x44502f, { roughness: 1, transparent: true, opacity: 0.55 }), 0, 0.35, 0);
        for (let f = 1; f < floors; f++) box(group, w + 0.16, 0.22, d + 0.16, trimMat, 0, f * fh, 0);

        // Cửa vào cầu thang (cả mặt trước và sau) + mái hiên + dải kính thang bộ
        const doorXs = [-w * 0.25, w * 0.25];
        for (const fs of [1, -1]) {
            for (const dx of doorXs) {
                const zf = fs * (d / 2);
                box(group, 2.6, 3.0, 0.5, dark, dx, 1.5, zf + fs * 0.25);
                box(group, 4.4, 0.26, 2.2, trimMat, dx, 3.5, zf + fs * 1.1);
                box(group, 0.25, 3.5, 0.25, trimMat, dx - 1.9, 1.75, zf + fs * 2.0);
                box(group, 0.25, 3.5, 0.25, trimMat, dx + 1.9, 1.75, zf + fs * 2.0);
                box(group, 3.8, 0.3, 1.4, stdMat(0x77796f), dx, 0.15, zf + fs * 1.2);
                box(group, 1.5, h - 4.2, 0.12, glassBroken, dx, 4 + (h - 4.2) / 2, zf + fs * 0.07);
            }
        }
        // Bảng số nhà
        const hn = new THREE.Mesh(
            new THREE.PlaneGeometry(2.0, 0.75),
            new THREE.MeshStandardMaterial({ map: makeHouseNumberTexture(STREETS[seed % STREETS.length], 3 + seed * 2), roughness: 0.6 })
        );
        hn.position.set(doorXs[1] + 2.5, 2.6, d / 2 + 0.07);
        group.add(hn);

        facadeWindows(group, w, h, d, floors, seed, {
            skip: (side, wx, fl) => (side === 'f' || side === 'b') && doorXs.some((dx) => Math.abs(wx - dx) < (fl === 0 ? 2.4 : 1.2))
        });

        // Ban công (instanced)
        const countZ = Math.max(2, Math.floor(w / 3.4));
        const balcCols = Math.max(1, Math.floor(countZ / 3));
        const nB = balcCols * (floors - 1);
        if (nB > 0) {
            const balc = new THREE.InstancedMesh(boxGeo(3.2, 1.05, 1.15), stdMat(0x6d726b, { roughness: 0.95 }), nB);
            const rail = new THREE.InstancedMesh(boxGeo(3.4, 0.07, 1.25), stdMat(0x5b3a28, { roughness: 1 }), nB);
            const dm = new THREE.Object3D();
            let k = 0;
            for (let floor = 1; floor < floors; floor++) {
                for (let b = 0; b < balcCols; b++) {
                    const bx = -w * 0.32 + b * ((w * 0.64) / Math.max(1, balcCols - 1));
                    dm.position.set(bx, floor * fh + 0.8, d / 2 + 0.55);
                    dm.updateMatrix();
                    balc.setMatrixAt(k, dm.matrix);
                    dm.position.y += 0.58;
                    dm.updateMatrix();
                    rail.setMatrixAt(k, dm.matrix);
                    k++;
                }
            }
            group.add(balc, rail);
        }

        // Mái: tấm đan, lan can, buồng thang máy, bể nước, ăng-ten, cây mọc trên mái
        box(group, w + 0.9, 0.7, d + 0.9, dark, 0, h + 0.35, 0);
        box(group, w + 0.9, 0.8, 0.25, trimMat, 0, h + 1.1, d / 2 + 0.3);
        box(group, w + 0.9, 0.8, 0.25, trimMat, 0, h + 1.1, -d / 2 - 0.3);
        box(group, 0.25, 0.8, d + 0.9, trimMat, w / 2 + 0.3, h + 1.1, 0);
        box(group, 0.25, 0.8, d + 0.9, trimMat, -w / 2 - 0.3, h + 1.1, 0);
        box(group, w * 0.24, 3.2, d * 0.28, stdMat(0x7d8077), -w * 0.2, h + 2.1, 0);
        const brokenRoof = box(group, w * 0.3, 0.4, d * 0.24, dark, w * 0.2, h + 0.85, d * 0.12);
        brokenRoof.rotation.z = 0.09;
        if (seed % 2 === 0) {
            const tankM = stdMat(0x5b6158, { metalness: 0.5, roughness: 0.8 });
            cyl(group, 1.6, 1.6, 2.6, 12, tankM, w * 0.32, h + 2.6, -d * 0.2);
            for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(group, 0.15, 1.4, 0.15, tankM, w * 0.32 + lx, h + 1.3, -d * 0.2 + lz);
        }
        for (let a = 0; a < 3; a++) {
            const ax = rr(-w * 0.4, w * 0.4);
            const az = rr(-d * 0.3, d * 0.3);
            cyl(group, 0.05, 0.05, 5, 4, trimMat, ax, h + 3.1, az);
            box(group, 1.8, 0.06, 0.06, trimMat, ax, h + 4.6, az);
            box(group, 1.2, 0.06, 0.06, trimMat, ax, h + 3.9, az);
        }
        if (seed % 3 !== 0) {
            const crownM = stdMat(0x3b5233, { roughness: 1 });
            for (let t = 0; t < 2; t++) {
                const c = new THREE.Mesh(new THREE.IcosahedronGeometry(rr(1.0, 1.6), 0), crownM);
                c.position.set(rr(-w * 0.35, w * 0.35), h + 1.7, rr(-d * 0.3, d * 0.3));
                group.add(c);
            }
        }

        // Khẩu hiệu trên mái: bảng + trụ đỡ + hai ngôi sao đỏ
        if (rooftopSlogan) {
            const bw = Math.min(w * 0.82, 46);
            const bh = bw / 6.4;
            const by = h + 1.0 + bh / 2 + 0.7;
            signBoard(group, rooftopSlogan, '#7e241d', '#ece3cc', bw, 0, by, d / 2 - 0.8);
            for (const px of [-bw * 0.4, 0, bw * 0.4]) box(group, 0.3, 1.8, 0.3, dkMat, px, h + 1.6, d / 2 - 0.8);
            const starM = stdMat(0x9e2a22, { roughness: 0.7 });
            for (const sx of [-1, 1]) {
                const star = new THREE.Mesh(starGeometry(2.0, 0.5), starM);
                star.position.set(sx * (bw / 2 + 2.4), by, d / 2 - 1.05);
                group.add(star);
            }
        }

        // Vệt ố nước mưa trên mặt tiền
        const nStain = 12;
        const stains = new THREE.InstancedMesh(
            new THREE.PlaneGeometry(1.2, 1),
            stdMat(0x120e0a, { transparent: true, opacity: 0.2, depthWrite: false }),
            nStain
        );
        const sd = new THREE.Object3D();
        for (let i = 0; i < nStain; i++) {
            const front = i % 2 === 0;
            const len = rr(4, 10);
            sd.position.set(rr(-w / 2 + 2, w / 2 - 2), rr(5, h - 4), front ? d / 2 + 0.035 : -d / 2 - 0.035);
            sd.rotation.set(0, front ? 0 : Math.PI, 0);
            sd.scale.set(rr(0.6, 1.6), len, 1);
            sd.updateMatrix();
            stains.setMatrixAt(i, sd.matrix);
        }
        group.add(stains);

        // Tranh ghép trên đầu hồi
        if (seed % 3 === 1) {
            const mw = Math.min(d - 4, 16);
            const mural = new THREE.Mesh(
                new THREE.PlaneGeometry(mw, mw / 2),
                new THREE.MeshStandardMaterial({ map: makeMuralTexture(seed), roughness: 0.7 })
            );
            mural.position.set(w / 2 + 0.07, h * 0.72, 0);
            mural.rotation.y = Math.PI / 2;
            group.add(mural);
        }

        group.position.set(x, 0, z);
        scene.add(group);
        addBoxCollider(x, h / 2, z, w, h, d);
        reserve(x, z, w, d, 8);
        scatterRubble(x, z, w, d, 6);
        return group;
    }

    // ======================================================================
    // 4. KHỐI DÂN DỤNG CHUNG (bệnh viện, trường, siêu thị, ...)
    // ======================================================================
    function civicBlock(cx, cz, w, h, d, seed, o = {}) {
        const g = newGroup();
        let faces;
        if (o.color !== undefined) {
            const m = stdMat(o.color, { roughness: 0.92 });
            faces = m;
        } else {
            faces = [concreteMat(seed, d, h), concreteMat(seed, d, h), stdMat(0x3a3d39), stdMat(0x3a3d39), concreteMat(seed, w, h), concreteMat(seed, w, h)];
        }
        const main = new THREE.Mesh(boxGeo(w, h, d), faces);
        main.position.y = h / 2;
        main.castShadow = true;
        main.receiveShadow = true;
        g.add(main);
        box(g, w + 0.3, 1.0, d + 0.3, stdMat(0x4a4d48), 0, 0.5, 0);
        box(g, w + 0.42, 0.6, d + 0.42, stdMat(0x44502f, { roughness: 1, transparent: true, opacity: 0.5 }), 0, 0.3, 0);
        box(g, w + 0.8, 0.6, d + 0.8, stdMat(0x2f3534, { roughness: 1 }), 0, h + 0.3, 0);
        if (o.win) facadeWindows(g, w, h, d, o.win.floors, seed, o.win);
        g.position.set(cx, 0, cz);
        scene.add(g);
        addBoxCollider(cx, h / 2, cz, w, h, d);
        reserve(cx, cz, w, d, 6);
        scatterRubble(cx, cz, w, d, 4);
        return g;
    }

    // ======================================================================
    // 5. XE CỘ BỎ HOANG
    // ======================================================================
    const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 10);
    function addCar(x, z, ry, color, o = {}) {
        const car = newGroup();
        const body = stdMat(color, { roughness: 0.78, metalness: 0.25 });
        const glass = stdMat(0x121817, { roughness: 0.35 });
        const rust = stdMat(0x6b3a22, { roughness: 1 });
        const tire = stdMat(0x131313, { roughness: 1 });
        box(car, 4.3, 0.85, 1.8, body, 0, 0.78, 0);
        box(car, 2.3, 0.8, 1.62, glass, -0.1, 1.55, 0);
        box(car, 2.0, 0.1, 1.64, body, -0.1, 1.98, 0);
        box(car, 4.34, 0.2, 1.84, rust, 0, 0.45, 0);
        box(car, 1.1, 0.04, 0.8, rust, 1.3, 1.22, 0.3);
        box(car, 0.15, 0.4, 1.5, stdMat(0x2a2a28), 2.18, 0.7, 0);
        box(car, 0.12, 0.2, 0.3, stdMat(0xb59428), 2.2, 0.95, 0.65);
        box(car, 0.12, 0.2, 0.3, stdMat(0xb59428), 2.2, 0.95, -0.65);
        if (o.cross) {
            box(car, 0.9, 0.04, 0.2, stdMat(0xa02a22), -0.1, 2.05, 0);
            box(car, 0.2, 0.04, 0.9, stdMat(0xa02a22), -0.1, 2.05, 0);
        }
        for (const [wx, wz] of [[1.35, 0.92], [1.35, -0.92], [-1.35, 0.92], [-1.35, -0.92]]) {
            const wh = new THREE.Mesh(wheelGeo, tire);
            wh.rotation.x = Math.PI / 2;
            wh.position.set(wx, 0.38, wz);
            car.add(wh);
        }
        car.position.set(x, 0, z);
        car.rotation.y = ry;
        scene.add(car);
        const alongX = Math.abs(Math.sin(ry)) < 0.5;
        addBoxCollider(x, 1, z, alongX ? 4.4 : 1.9, 2, alongX ? 1.9 : 4.4);
    }

    function addBus(x, z, ry, color) {
        const bus = newGroup();
        const lower = stdMat(color, { roughness: 0.8, metalness: 0.2 });
        const upper = stdMat(0xc9c2ac, { roughness: 0.85 });
        const glass = stdMat(0x121817, { roughness: 0.35 });
        const tire = stdMat(0x131313, { roughness: 1 });
        box(bus, 11, 1.3, 2.6, lower, 0, 1.3, 0);
        box(bus, 11, 1.4, 2.58, upper, 0, 2.65, 0);
        box(bus, 10.6, 0.9, 2.66, glass, 0, 2.55, 0);
        box(bus, 11.1, 0.18, 2.7, stdMat(0x5a5e58), 0, 3.4, 0);
        box(bus, 0.12, 1.0, 2.3, glass, 5.52, 2.2, 0);
        box(bus, 0.1, 0.4, 1.2, stdMat(0xd6d0b8), 5.55, 3.1, 0);
        for (const wx of [-3.6, 3.6, 2.4]) {
            for (const wz of [1.3, -1.3]) {
                const wh = new THREE.Mesh(cylGeo(0.55, 0.55, 0.4, 12), tire);
                wh.rotation.x = Math.PI / 2;
                wh.position.set(wx, 0.55, wz);
                bus.add(wh);
            }
        }
        bus.position.set(x, 0, z);
        bus.rotation.y = ry;
        scene.add(bus);
        addBoxCollider(x, 1.8, z, 11.4, 3.6, 2.9);
    }

    function addFireTruck(x, z, ry) {
        const t = newGroup();
        const red = stdMat(0x8a2a22, { roughness: 0.75, metalness: 0.2 });
        const tire = stdMat(0x131313, { roughness: 1 });
        box(t, 7.5, 2.1, 2.5, red, 0, 1.5, 0);
        box(t, 2.2, 2.2, 2.5, red, 3.2, 1.6, 0);
        box(t, 0.1, 1.0, 2.3, stdMat(0x121817), 4.32, 2.1, 0);
        box(t, 5.5, 0.15, 0.5, stdMat(0xd6d0b8), -0.5, 2.7, 0);
        box(t, 5.5, 0.15, 0.5, stdMat(0xd6d0b8), -0.5, 2.7, 0.7);
        box(t, 7.5, 0.4, 2.55, stdMat(0xd6d0b8), 0, 1.0, 0);
        for (const wx of [-2.6, 0.2, 3.2]) {
            for (const wz of [1.2, -1.2]) {
                const wh = new THREE.Mesh(cylGeo(0.6, 0.6, 0.45, 12), tire);
                wh.rotation.x = Math.PI / 2;
                wh.position.set(wx, 0.6, wz);
                t.add(wh);
            }
        }
        t.position.set(x, 0, z);
        t.rotation.y = ry;
        scene.add(t);
        const alongX = Math.abs(Math.sin(ry)) < 0.5;
        addBoxCollider(x, 1.8, z, alongX ? 8 : 2.8, 3.6, alongX ? 2.8 : 8);
    }

    function scatterVehicles() {
        const placed = [[-1985, 1544.5], [-1385, 1535.5]];
        addBus(-1985, 1544.5, Math.PI, 0x8a3a2a);
        addBus(-1385, 1535.5, 0, 0x2f5a73);
        const colors = [0x7a8a6a, 0x9c4a3a, 0x6f7f8c, 0xb8a46a, 0x4b5b4a, 0x8c8c82, 0x5f4b6b];
        let n = 0;
        let tries = 0;
        while (n < 26 && tries < 500) {
            tries++;
            const horiz = rnd() < 0.5;
            let x;
            let z;
            let ry;
            if (horiz) {
                const rz = pick(IZ);
                z = rz + (rnd() < 0.5 ? -4.4 : 4.4);
                x = rr(-2200, -1100);
                ry = z > rz ? 0 : Math.PI;
                if (IX.some((ix) => Math.abs(x - ix) < 22)) continue;
            } else {
                const rx = pick(IX);
                x = rx + (rnd() < 0.5 ? -4.4 : 4.4);
                z = rr(1030, 2070);
                ry = x > rx ? Math.PI / 2 : -Math.PI / 2;
                if (IZ.some((iz) => Math.abs(z - iz) < 22)) continue;
                if (Math.abs(z - 1345) < 16) continue;
            }
            if (Math.abs(x + 1650) < 70 && z > 1545 && z < 1790) continue;
            if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < 16)) continue;
            placed.push([x, z]);
            addCar(x, z, ry, pick(colors));
            n++;
        }
    }

    // ======================================================================
    // 6. KHÁCH SẠN POLISSYA
    // ======================================================================
    function buildPolissyaHotel(x, z) {
        const hotel = newGroup();
        const wallMat = stdMat(0x8d8b7e, { roughness: 0.94 });
        const lightMat = stdMat(0xa7a595, { roughness: 0.9 });
        const darkMat = stdMat(0x2a3130, { roughness: 1 });
        const glassMat = stdMat(0x1d2b2d, { roughness: 0.35 });

        const podium = box(hotel, 44, 12, 24, wallMat, 0, 6, 0);
        podium.castShadow = true;
        box(hotel, 40, 4, 0.4, glassMat, 0, 5, 12.1);
        box(hotel, 44.6, 0.7, 24.6, darkMat, 0, 12.2, 0);
        box(hotel, 16, 0.5, 7, darkMat, -2, 7.4, 15.5);
        for (const cx of [-9, -5, -1, 5]) box(hotel, 0.5, 7.4, 0.5, lightMat, cx, 3.7, 18.5);
        box(hotel, 14, 0.3, 4, stdMat(0x77796f), -2, 0.15, 14.5);
        const cafe = box(hotel, 16, 5, 12, wallMat, 30, 2.5, 2);
        cafe.castShadow = true;
        box(hotel, 14, 2.6, 0.3, glassMat, 30, 2.8, 8.1);
        box(hotel, 16.6, 0.5, 12.6, darkMat, 30, 5.2, 2);

        const tower = box(hotel, 30, 56, 18, wallMat, -4, 28, -2);
        tower.castShadow = true;
        tower.receiveShadow = true;
        const tg = new THREE.Group();
        tg.position.set(-4, 0, -2);
        hotel.add(tg);
        facadeWindows(tg, 30, 56, 18, 10, 3, { y0: 14.5, fh: 4.1, spacing: 2.3, winW: 1.2, winH: 1.8 });
        for (let i = 0; i <= 13; i++) {
            const fx = -4 - 15 + (i * 30) / 13;
            box(hotel, 0.7, 42, 0.9, lightMat, fx, 34, 7.45);
            box(hotel, 0.7, 42, 0.9, lightMat, fx, 34, -11.45);
        }
        for (let f = 1; f < 11; f++) {
            box(hotel, 30.4, 0.3, 18.4, stdMat(0x6a6d63), -4, 12 + f * 4.1, -2);
        }

        box(hotel, 32, 4.5, 20, darkMat, -4, 58, -2);
        box(hotel, 31.2, 2.8, 19.2, glassMat, -4, 58, -2);
        box(hotel, 32.6, 0.6, 20.6, darkMat, -4, 60.5, -2);

        signBoard(hotel, 'ГОСТИНИЦА «ПОЛЕСЬЕ»', '#2c4852', '#e8e2cf', 30, -4, 63.4, 7.2);
        for (const px of [-16, -4, 8]) box(hotel, 0.35, 2.4, 0.35, darkMat, px, 61.8, 7.2);
        cyl(hotel, 0.15, 0.3, 14, 6, stdMat(0x6b7068, { metalness: 0.5 }), 6, 68, -6);
        box(hotel, 4, 3, 4, lightMat, -10, 62.4, -6);
        const star = new THREE.Mesh(starGeometry(2.4, 0.5), stdMat(0x9e2a22, { roughness: 0.7 }));
        star.position.set(6, 77, -6.25);
        hotel.add(star);

        hotel.position.set(x, 0, z);
        scene.add(hotel);
        addBoxCollider(x, 6, z, 44, 12, 24);
        addBoxCollider(x - 4, 28, z - 2, 30, 56, 18);
        addBoxCollider(x + 30, 2.5, z + 2, 16, 5, 12);
        reserve(x + 8, z, 66, 40, 8);
    }

    // ======================================================================
    // 7. HỒ BƠI "LAZURNY"
    // ======================================================================
    function buildAzurePool(x, z) {
        const pool = newGroup();
        const wallMat = stdMat(0x868a82, { roughness: 0.92 });
        const glassMat = stdMat(0x263f45, { roughness: 0.25, metalness: 0.2 });
        const trimMat = stdMat(0x3b5861, { roughness: 0.8 });
        const dark = stdMat(0x2a3130, { roughness: 1 });

        const hall = box(pool, 46, 16, 28, wallMat, 0, 8, 0);
        hall.castShadow = true;
        box(pool, 38, 11, 0.6, glassMat, 0, 8.2, 14.1);
        for (let i = -4; i <= 4; i++) box(pool, 0.5, 11.2, 0.8, wallMat, i * 4.2, 8.2, 14.3);
        box(pool, 46.6, 1.8, 28.6, trimMat, 0, 15.2, 0);
        box(pool, 47, 0.6, 29, dark, 0, 16.3, 0);
        for (const sx of [-12, 0, 12]) box(pool, 8, 0.5, 14, glassMat, sx, 16.8, -2);
        signBoard(pool, 'БАССЕЙН «ЛАЗУРНЫЙ»', '#2c4f5c', '#e6e2cf', 34, 0, 19.2, 13.6);
        for (const px of [-14, 0, 14]) box(pool, 0.3, 1.8, 0.3, dark, px, 17.6, 13.6);
        box(pool, 12, 0.4, 5, dark, 0, 5.4, 17);
        box(pool, 0.4, 5.4, 0.4, wallMat, -5.5, 2.7, 19);
        box(pool, 0.4, 5.4, 0.4, wallMat, 5.5, 2.7, 19);
        box(pool, 10, 0.3, 3, stdMat(0x77796f), 0, 0.15, 17.5);
        const dive = box(pool, 5, 9, 5, trimMat, -30, 4.5, -4);
        dive.castShadow = true;
        box(pool, 6, 0.4, 6, wallMat, -30, 9.2, -4);
        box(pool, 0.2, 9, 0.2, dark, -27, 4.5, -1);

        pool.position.set(x, 0, z);
        scene.add(pool);
        addBoxCollider(x, 8, z, 46, 16, 28);
        addBoxCollider(x - 30, 4.5, z - 4, 5, 9, 5);
        reserve(x - 8, z, 62, 36, 8);
    }

    // ======================================================================
    // 8. ĐÀI TƯỞNG NIỆM LỰC LƯỢNG THANH LÝ
    // ======================================================================
    function buildLiquidatorsMonument(x, z) {
        const mon = newGroup();
        const granite = stdMat(0x383b3a, { roughness: 0.75 });
        const ashStone = stdMat(0x7c7f78, { roughness: 0.9 });
        const bronze = stdMat(0x6e5538, { metalness: 0.5, roughness: 0.6 });

        const base = new THREE.Mesh(boxGeo(14, 1.0, 14), ashStone);
        base.position.y = 0.5;
        const step = new THREE.Mesh(boxGeo(11, 0.5, 11), ashStone);
        step.position.y = 1.2;
        const plinth = new THREE.Mesh(boxGeo(8, 1.4, 8), granite);
        plinth.position.y = 2.1;
        const obelisk = new THREE.Mesh(boxGeo(3.4, 9.5, 2.2), granite);
        obelisk.position.y = 7.55;
        const flame = new THREE.Mesh(new THREE.ConeGeometry(1.1, 3.2, 6), bronze);
        flame.position.y = 13.9;

        const plaqueTex = createSignTexture('ЛИКВИДАТОРАМ', '#2b2e2d', '#e3dcc8', 'ТЕМ, КТО СПАС МИР • 1986');
        const plaque = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 2.6), new THREE.MeshBasicMaterial({ map: plaqueTex }));
        plaque.position.set(0, 5.2, 1.13);
        const plaqueBack = plaque.clone();
        plaqueBack.position.z = -1.13;
        plaqueBack.rotation.y = Math.PI;

        mon.add(base, step, plinth, obelisk, flame, plaque, plaqueBack);
        // Hai khối tượng nhỏ hai bên (mũ chữa cháy bằng đồng)
        for (const sx of [-4.8, 4.8]) {
            box(mon, 1.6, 2.6, 1.6, granite, sx, 2.3, 0);
            const helm = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), bronze);
            helm.position.set(sx, 3.6, 0);
            mon.add(helm);
        }
        mon.position.set(x, 0, z);
        scene.add(mon);
        addBoxCollider(x, 3, z, 8, 6, 8);

        // Nến & hoa tưởng niệm
        for (let i = 0; i < 22; i++) {
            const a = rr(0, Math.PI * 2);
            const r = rr(4.8, 6.6);
            L.flowers.push({ x: x + Math.cos(a) * r, y: 0.55, z: z + Math.sin(a) * r, c: pick([0x9e2a22, 0xb83c2b, 0xd4ae2a, 0xe6e2cf]), sx: rr(0.8, 1.3), sy: rr(0.8, 1.3), sz: rr(0.8, 1.3) });
        }
        reserve(x, z, 16, 16, 4);
    }

    // ======================================================================
    // 9. BIA CỬA NGÕ "ПРИПЯТЬ 1970"
    // ======================================================================
    function buildPripyatEntranceStele(x, z) {
        const stele = newGroup();
        const whiteConcrete = stdMat(0xc8c5b8, { roughness: 0.9 });
        const darkBase = stdMat(0x454944, { roughness: 0.95 });
        const redAccent = stdMat(0x8c2920, { roughness: 0.8 });

        const step1 = new THREE.Mesh(boxGeo(28, 1.2, 10), darkBase);
        step1.position.y = 0.6;
        const step2 = new THREE.Mesh(boxGeo(23, 1.2, 7.5), darkBase);
        step2.position.y = 1.8;
        stele.add(step1, step2);

        const mainSlab = new THREE.Mesh(boxGeo(14, 7.5, 2.4), whiteConcrete);
        mainSlab.position.set(-3.2, 6.1, 0);
        stele.add(mainSlab);

        const titleTex = createSignTexture('ПРИПЯТЬ', '#c8c5b8', '#232724', 'ГОРОД ЭНЕРГЕТИКОВ • УССР');
        const titleFront = new THREE.Mesh(new THREE.PlaneGeometry(13.2, 5.2), new THREE.MeshBasicMaterial({ map: titleTex }));
        titleFront.position.set(-3.2, 6.4, 1.23);
        stele.add(titleFront);

        const yearPillar = new THREE.Mesh(boxGeo(5.2, 10.5, 2.8), whiteConcrete);
        yearPillar.position.set(6.8, 7.6, 0);
        stele.add(yearPillar);

        const yearTex = createSignTexture('1970', '#8c2920', '#f0e7cf', '★ СССР ★');
        const yearPlate = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 3.6), new THREE.MeshBasicMaterial({ map: yearTex }));
        yearPlate.position.set(6.8, 9.8, 1.43);
        stele.add(yearPlate);

        const torchFin = new THREE.Mesh(boxGeo(1.1, 3.8, 3.4), redAccent);
        torchFin.position.set(6.8, 13.8, 0);
        torchFin.rotation.z = -0.18;
        stele.add(torchFin);

        for (const sx of [-9.5, -3.2, 3.1]) {
            const st = new THREE.Mesh(starGeometry(0.8, 0.25), redAccent);
            st.position.set(sx, 9.6, 1.1);
            stele.add(st);
        }
        box(stele, 16, 0.6, 3.4, stdMat(0x3b3f39), -3.2, 2.7, 1.2);

        stele.position.set(x, 0, z);
        scene.add(stele);
        addBoxCollider(x, 5, z, 28, 10, 10);
        reserve(x, z, 30, 12, 6);
    }

    // ======================================================================
    // 10. CUNG VĂN HÓA ENERGETIK
    // ======================================================================
    function buildEnergetikPalace(x, z) {
        const palace = newGroup();
        const wallMat = stdMat(0x9b9789, { roughness: 0.92 });
        const glassMat = stdMat(0x203236, { roughness: 0.25, metalness: 0.25 });
        const darkMat = stdMat(0x2f3534, { roughness: 1 });

        const hall = box(palace, 54, 18, 28, wallMat, 0, 9, 0);
        hall.castShadow = true;
        box(palace, 42, 12, 0.6, glassMat, 0, 8.5, -14.1);
        for (let i = -3; i <= 3; i++) box(palace, 1.3, 16, 1.6, wallMat, i * 6.8, 8, -14.8);
        for (let s = 0; s < 4; s++) box(palace, 50 + s * 1.6, 0.3, 1.6, stdMat(0x77796f), 0, 0.15 + s * 0.3, -17 - s * 1.2 + 3);

        const mosaicPanel = new THREE.Mesh(
            new THREE.PlaneGeometry(24, 9),
            new THREE.MeshStandardMaterial({ map: makeSovietMosaicTexture(), roughness: 0.65 })
        );
        mosaicPanel.position.set(14, 10, -14.35);
        mosaicPanel.rotation.y = Math.PI;
        palace.add(mosaicPanel);

        signBoard(palace, 'ДВОРЕЦ КУЛЬТУРЫ «ЭНЕРГЕТИК»', '#7e241d', '#ece3cc', 44, 0, 21.6, -13.2);
        for (const px of [-18, 0, 18]) box(palace, 0.4, 2.2, 0.4, darkMat, px, 19.6, -13.2);
        box(palace, 55.5, 0.9, 29.5, darkMat, 0, 18.4, 0);

        // Tháp sân khấu phía sau + gian phụ
        const fly = box(palace, 30, 26, 18, wallMat, 0, 13, 23);
        fly.castShadow = true;
        box(palace, 30.6, 0.8, 18.6, darkMat, 0, 26.4, 23);
        box(palace, 14, 8, 12, wallMat, -34, 4, 6);
        box(palace, 14.6, 0.6, 12.6, darkMat, -34, 8.3, 6);
        facadeWindows(palace, 54, 18, 28, 1, 5, { y0: 12.5, fh: 5, spacing: 5, sides: ['b', 'r', 'l'], winW: 1.6, winH: 1.6 });

        palace.position.set(x, 0, z);
        scene.add(palace);
        addBoxCollider(x, 9, z, 54, 18, 28);
        addBoxCollider(x, 13, z + 23, 30, 26, 18);
        addBoxCollider(x - 34, 4, z + 6, 14, 8, 12);
        reserve(x - 5, z + 8, 80, 60, 6);
    }

    // ======================================================================
    // 11. CÔNG VIÊN GIẢI TRÍ
    // ======================================================================
    function buildAmusementPark(x, z) {
        const park = newGroup();
        const rustSteel = stdMat(0x676f5c, { metalness: 0.5, roughness: 0.72 });
        const podYellow = stdMat(0xb59428, { roughness: 0.78 });
        const podRed = stdMat(0x9e3228, { roughness: 0.78 });
        const darkMetal = stdMat(0x383d39, { metalness: 0.6, roughness: 0.7 });

        // Cổng chào
        box(park, 1.6, 8.5, 1.6, rustSteel, -10, 4.25, -24);
        box(park, 1.6, 8.5, 1.6, rustSteel, 10, 4.25, -24);
        box(park, 23, 2.4, 1.8, rustSteel, 0, 8.8, -24);
        const archSign = new THREE.Mesh(
            new THREE.PlaneGeometry(21, 2.0),
            new THREE.MeshBasicMaterial({ map: makeRooftopSloganTexture('ПАРК КУЛЬТУРЫ И ОТДЫХА', '#35453b', '#e6dfc8') })
        );
        archSign.position.set(0, 8.8, -24.95);
        archSign.rotation.y = Math.PI;
        park.add(archSign);
        box(park, 5, 3, 3.5, stdMat(0x7d8077), 14, 1.5, -22);
        box(park, 5.4, 0.3, 3.9, stdMat(0x8c2920), 14, 3.1, -22);

        // Vòng đu quay: 2 vành, 16 nan hoa, 16 cabin vàng/đỏ
        const wheelGroup = new THREE.Group();
        wheelGroup.position.y = 38;
        for (const wz of [-2, 2]) {
            const rim = new THREE.Mesh(new THREE.TorusGeometry(28, 1.0, 10, 48), rustSteel);
            rim.position.z = wz;
            wheelGroup.add(rim);
            const inner = new THREE.Mesh(new THREE.TorusGeometry(18, 0.6, 8, 36), rustSteel);
            inner.position.z = wz;
            wheelGroup.add(inner);
        }
        const pods = [];
        for (let i = 0; i < 16; i++) {
            const a = (i * Math.PI) / 8;
            for (const wz of [-2, 2]) {
                const spoke = new THREE.Mesh(cylGeo(0.2, 0.2, 28, 6), darkMetal);
                spoke.position.set(Math.cos(a) * 14, Math.sin(a) * 14, wz);
                spoke.rotation.z = a - Math.PI / 2;
                wheelGroup.add(spoke);
            }
            const podGroup = new THREE.Group();
            const hanger = new THREE.Mesh(cylGeo(0.18, 0.18, 2.2, 6), darkMetal);
            hanger.position.y = -1.1;
            const podBody = new THREE.Mesh(boxGeo(4.2, 3.2, 3.2), i % 2 === 0 ? podYellow : podRed);
            podBody.position.y = -3.2;
            const podRoof = new THREE.Mesh(boxGeo(4.6, 0.45, 3.6), rustSteel);
            podRoof.position.y = -1.5;
            const podWin = new THREE.Mesh(boxGeo(4.25, 1.3, 3.25), stdMat(0x121817, { roughness: 0.4 }));
            podWin.position.y = -3.0;
            podGroup.add(hanger, podBody, podRoof, podWin);
            podGroup.position.set(Math.cos(a) * 28, Math.sin(a) * 28, 0);
            wheelGroup.add(podGroup);
            pods.push(podGroup);
        }
        park.add(wheelGroup);

        const axle = new THREE.Mesh(cylGeo(2.2, 2.2, 9.5, 16), darkMetal);
        axle.rotation.x = Math.PI / 2;
        axle.position.y = 38;
        park.add(axle);
        for (const zOff of [-3.6, 3.6]) {
            for (const dir of [-1, 1]) {
                const leg = box(park, 1.6, 41.5, 1.6, rustSteel, dir * 8.5, 19.5, zOff);
                leg.rotation.z = dir * 0.36;
            }
            box(park, 14, 0.8, 1.4, rustSteel, 0, 2.5, zOff);
            box(park, 15, 0.8, 1.2, rustSteel, 0, 20, zOff);
        }
        for (const dir of [-1, 1]) box(park, 4, 1.2, 10, stdMat(0x6f726a), dir * 14.5, 0.6, 0);

        // Xe điện đụng
        box(park, 28, 0.4, 20, stdMat(0x3b403c, { metalness: 0.4, roughness: 0.8 }), 36, 0.2, 4);
        box(park, 29, 0.8, 21, rustSteel, 36, 6.2, 4);
        for (const px of [23, 36, 49]) for (const pz of [-5, 13]) cyl(park, 0.35, 0.4, 6, 8, darkMetal, px, 3, pz);
        box(park, 28, 0.9, 0.3, rustSteel, 36, 0.7, -6);
        box(park, 28, 0.9, 0.3, rustSteel, 36, 0.7, 14);
        const carColors = [0x9e3228, 0x2e6478, 0xb88c28, 0x3e6b48];
        for (let c = 0; c < 6; c++) {
            const car = new THREE.Mesh(boxGeo(2.6, 1.1, 1.7), stdMat(carColors[c % 4], { roughness: 0.7 }));
            car.position.set(27 + (c % 3) * 8, 0.95, Math.floor(c / 3) * 7);
            car.rotation.y = c * 0.7 - 0.5;
            park.add(car);
            const pole = cyl(park, 0.05, 0.05, 5.4, 4, darkMetal, car.position.x, 3.5, car.position.z);
            pole.rotation.z = 0.04;
        }

        // Vòng ngựa gỗ (carousel)
        const carousel = new THREE.Group();
        carousel.position.set(-38, 0, 6);
        const cBase = new THREE.Mesh(cylGeo(7, 7, 0.6, 20), stdMat(0x5b5f57, { roughness: 0.9 }));
        cBase.position.y = 0.5;
        const cColumn = new THREE.Mesh(cylGeo(1.1, 1.1, 6.5, 10), darkMetal);
        cColumn.position.y = 3.6;
        const cRoof = new THREE.Mesh(new THREE.ConeGeometry(8.4, 2.8, 14), podRed);
        cRoof.position.y = 7.4;
        carousel.add(cBase, cColumn, cRoof);
        for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI * 2) / 8;
            const px = Math.cos(a) * 5;
            const pz = Math.sin(a) * 5;
            cyl(carousel, 0.08, 0.08, 6, 5, rustSteel, px, 3.6, pz);
            box(carousel, 1.3, 0.8, 0.45, i % 2 ? podYellow : stdMat(0xd6d0b8), px, 1.9, pz, -a);
            box(carousel, 0.4, 0.9, 0.35, i % 2 ? podYellow : stdMat(0xd6d0b8), px + Math.cos(a) * 0.5, 2.5, pz + Math.sin(a) * 0.5, -a);
        }
        park.add(carousel);

        // Đu quay dây xích (chairoplane)
        const swing = new THREE.Group();
        swing.position.set(0, 0, 22);
        box(swing, 2.4, 0.6, 2.4, stdMat(0x5b5f57), 0, 0.3, 0);
        cyl(swing, 0.5, 0.7, 13, 8, darkMetal, 0, 6.8, 0);
        const swingTop = new THREE.Group();
        swingTop.position.y = 13;
        const disc = new THREE.Mesh(cylGeo(6.5, 6.5, 0.5, 16), podYellow);
        swingTop.add(disc);
        const swingChairs = [];
        for (let i = 0; i < 12; i++) {
            const a = (i * Math.PI * 2) / 12;
            const chair = new THREE.Group();
            chair.position.set(Math.cos(a) * 6, -0.2, Math.sin(a) * 6);
            const ch1 = cyl(chair, 0.03, 0.03, 4.2, 4, darkMetal, 0, -2.1, 0);
            const seat = box(chair, 0.8, 0.12, 0.7, i % 2 ? podRed : podYellow, 0, -4.2, 0);
            ch1.rotation.z = 0;
            swingTop.add(chair);
            swingChairs.push(chair);
            void seat;
        }
        swing.add(swingTop);
        park.add(swing);

        // Hàng rào + ghế dài + quầy vé
        for (let fx = -46; fx <= 50; fx += 6) {
            box(park, 0.18, 1.6, 0.18, darkMetal, fx, 0.8, -24.2);
        }
        box(park, 4, 3, 3, stdMat(0x7d8077), 44, 1.5, 22);
        box(park, 4.4, 0.3, 3.4, podRed, 44, 3.1, 22);

        park.position.set(x, 0, z);
        scene.add(park);
        addBoxCollider(x, 20, z, 34, 40, 11);
        addBoxCollider(x + 36, 3, z + 4, 28, 6, 20);
        addBoxCollider(x - 10, 4.2, z - 24, 1.6, 8.5, 1.6);
        addBoxCollider(x + 10, 4.2, z - 24, 1.6, 8.5, 1.6);
        addBoxCollider(x - 38, 4, z + 6, 15, 8, 15);
        addBoxCollider(x, 7, z + 22, 12, 14, 12);
        addBoxCollider(x + 14, 1.5, z - 22, 5, 3, 3.5);
        reserve(x + 2, z + 4, 104, 62, 6);

        return { wheelGroup, pods, carousel, swingTop, swingChairs };
    }

    // ======================================================================
    // 12. TRẠM KIỂM SOÁT КПП + HÀNG RÀO + THÁP CANH
    // ======================================================================
    function buildExclusionCheckpoint(x, z) {
        const cp = newGroup();
        const boothMat = stdMat(0x73786e, { roughness: 0.95 });
        const glassMat = stdMat(0x1c2829, { roughness: 0.3 });
        const redMat = stdMat(0x9c2820, { roughness: 0.7 });
        const whiteMat = stdMat(0xdcd7c8, { roughness: 0.8 });
        const wireMat = stdMat(0x454a46, { metalness: 0.6, roughness: 0.7 });

        box(cp, 5.5, 3.6, 4.5, boothMat, -12, 1.8, 0);
        box(cp, 6.3, 0.4, 5.3, redMat, -12, 3.8, 0);
        box(cp, 4.4, 1.4, 4.6, glassMat, -12, 2.3, 0);
        box(cp, 1.1, 1.8, 1.1, redMat, -8.5, 0.9, 0);
        for (let s = 0; s < 8; s++) box(cp, 2.1, 0.26, 0.26, s % 2 === 0 ? redMat : whiteMat, -7 + s * 2.1, 1.35, 0);
        for (const bx of [-16, 11, 14.5]) box(cp, 2.4, 1.1, 1.4, boothMat, bx, 0.55, 1.5);

        // Biển КПП phía trên chốt
        signBoard(cp, 'КПП «ПРИПЯТЬ» • СТОП', '#9e2a22', '#f0e7cf', 10, -8, 5.2, 0);
        cyl(cp, 0.12, 0.12, 4, 6, wireMat, -12.5, 2.3 + 2, 0);
        cyl(cp, 0.12, 0.12, 4, 6, wireMat, -3.5, 2.3 + 2, 0);

        // Nhím thép chống xe (hedgehog)
        for (const hx of [-24, -20, 18, 22]) {
            for (let k = 0; k < 3; k++) {
                const bar = box(cp, 0.18, 2.4, 0.18, wireMat, hx, 0.9, 2.4);
                bar.rotation.set(k * 1.05, k * 0.8, k * 0.6 + 0.2);
            }
        }

        // Tháp canh
        const tower = new THREE.Group();
        tower.position.set(-34, 0, 5);
        for (const [lx, lz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) box(tower, 0.3, 9, 0.3, wireMat, lx, 4.5, lz);
        box(tower, 3.8, 0.4, 3.8, boothMat, 0, 9, 0);
        box(tower, 3.4, 2.2, 3.4, boothMat, 0, 10.3, 0);
        box(tower, 3.5, 0.9, 3.5, glassMat, 0, 10.5, 0);
        box(tower, 4.4, 0.4, 4.4, redMat, 0, 11.6, 0);
        cp.add(tower);

        // Hàng rào cọc bê tông & dây thép gai
        for (const side of [-1, 1]) {
            const startX = side === -1 ? -16 : 11;
            const len = 160;
            for (let dx = 0; dx <= len; dx += 10) {
                box(cp, 0.28, 3.2, 0.28, boothMat, startX + side * dx, 1.6, 0);
                const arm = box(cp, 0.12, 0.8, 0.12, boothMat, startX + side * dx, 3.4, 0.3);
                arm.rotation.x = 0.7;
            }
            for (const wy of [0.8, 1.5, 2.2, 2.9]) box(cp, len, 0.06, 0.06, wireMat, startX + side * (len / 2), wy, 0);
            box(cp, len, 0.05, 0.05, wireMat, startX + side * (len / 2), 3.5, 0.55);
            addBoxCollider(x + startX + side * (len / 2), 1.6, z, len, 3.2, 0.6);
        }

        cp.position.set(x, 0, z);
        scene.add(cp);
        addBoxCollider(x - 12, 1.8, z, 5.5, 3.6, 4.5);
        addBoxCollider(x - 34, 5, z + 5, 4, 10, 4);
        reserve(x, z, 380, 26, 0);
    }

    // ======================================================================
    // 13. SÂN VẬN ĐỘNG "AVANGARD"
    // ======================================================================
    function buildStadium(x, z) {
        const g = newGroup();
        const dark = stdMat(0x2f3534, { roughness: 1 });
        const concrete = stdMat(0x7d8077, { roughness: 0.95 });
        box(g, 84, 0.1, 52, stdMat(0x7a4a3a, { roughness: 1 }), 0, 0.07, 0);
        box(g, 62, 0.14, 36, stdMat(0x5c6a43, { roughness: 1 }), 0, 0.1, 0);
        const lineM = stdMat(0xcfcbb6, { roughness: 1 });
        box(g, 62, 0.16, 0.2, lineM, 0, 0.12, 18);
        box(g, 62, 0.16, 0.2, lineM, 0, 0.12, -18);
        box(g, 0.2, 0.16, 36, lineM, 31, 0.12, 0);
        box(g, 0.2, 0.16, 36, lineM, -31, 0.12, 0);
        box(g, 0.2, 0.16, 36, lineM, 0, 0.12, 0);
        for (const gx of [-31, 31]) {
            box(g, 0.2, 2.4, 0.2, lineM, gx, 1.2, -3.6);
            box(g, 0.2, 2.4, 0.2, lineM, gx, 1.2, 3.6);
            box(g, 0.2, 0.2, 7.4, lineM, gx, 2.4, 0);
        }
        for (const sg of [-1, 1]) {
            for (let k = 0; k < 4; k++) {
                const sh = 0.8 * (k + 1);
                box(g, 70, sh, 1.9, k % 2 ? concrete : stdMat(0x6a6f66), 0, sh / 2, sg * (27 + k * 1.9));
                box(g, 70, 0.1, 1.2, stdMat(0x2f5a73, { roughness: 0.8 }), 0, sh + 0.05, sg * (27 + k * 1.9));
            }
        }
        // Mái khán đài phía bắc
        box(g, 72, 0.35, 10, dark, 0, 7, 33);
        for (const cx of [-34, -17, 0, 17, 34]) box(g, 0.6, 7, 0.6, concrete, cx, 3.5, 37);
        signBoard(g, 'СТАДИОН «АВАНГАРД»', '#2c4852', '#e8e2cf', 24, 0, 8.8, 28);
        // Bảng điểm đã chết
        box(g, 10, 5, 1, dark, 38, 5, -30);
        box(g, 1, 5, 1, concrete, 33.5, 2.5, -30);
        box(g, 1, 5, 1, concrete, 42.5, 2.5, -30);
        // Cột đèn pha
        for (const [fx, fz] of [[-42, -30], [42, -30], [-42, 30], [42, 30]]) {
            cyl(g, 0.3, 0.5, 26, 6, stdMat(0x6b7068, { metalness: 0.5 }), fx, 13, fz);
            box(g, 5, 3, 0.6, dark, fx, 26.5, fz);
            addBoxCollider(x + fx, 13, z + fz, 1, 26, 1);
        }
        g.position.set(x, 0, z);
        scene.add(g);
        addBoxCollider(x, 2, z - 31, 70, 4, 8);
        addBoxCollider(x, 2, z + 31, 70, 4, 8);
        addBoxCollider(x + 38, 2.5, z - 30, 10, 5, 1);
        reserve(x, z, 96, 76, 4);
    }

    // ======================================================================
    // 14. NHÀ MÁY ĐIỆN HẠT NHÂN CHERNOBYL (phông nền phía Đông)
    // ======================================================================
    function buildNuclearPlant(x, z) {
        const g = newGroup();
        const hallMat = stdMat(0x8a8d84, { roughness: 0.95 });
        const rustMat = stdMat(0x5c564a, { roughness: 1, metalness: 0.3 });
        const dark = stdMat(0x2d3231, { roughness: 1 });

        // Gian tuabin
        const hall = box(g, 90, 26, 32, hallMat, -12, 13, 0);
        hall.castShadow = true;
        box(g, 91, 1, 33, dark, -12, 26.5, 0);
        for (let i = -4; i <= 4; i++) box(g, 3, 12, 0.4, stdMat(0x1c2829), -12 + i * 9, 18, 16.1);
        // Tổ máy 4 + sarcophagus
        const reactor = box(g, 34, 45, 30, stdMat(0x7e7f76, { roughness: 0.95 }), 50, 22.5, 0);
        reactor.castShadow = true;
        const shell = box(g, 36, 12, 32, rustMat, 50, 51, 0);
        shell.rotation.z = 0.08;
        box(g, 10, 14, 10, rustMat, 62, 57, 6);
        for (let i = 0; i < 6; i++) {
            const beam = box(g, 0.8, 18, 0.8, dark, 36 + i * 5.5, 52, 16.3);
            beam.rotation.z = (i % 2 ? 1 : -1) * 0.4;
        }
        // Ống khói thông gió sọc đỏ trắng
        for (let b = 0; b < 6; b++) {
            const rt = 3.2 - b * 0.28;
            const rb = 3.5 - b * 0.28;
            cyl(g, rt, rb, 24, 14, b % 2 === 0 ? stdMat(0xa6322a) : stdMat(0xe6e2cf), 70, 12 + b * 24, -40);
        }
        box(g, 10, 6, 10, hallMat, 70, 3, -40);
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 8), new THREE.MeshBasicMaterial({ color: 0xe03c28 }));
        beacon.position.set(70, 158, -40);
        g.add(beacon);
        // Tháp giải nhiệt dang dở
        const prof = [];
        for (let y = 0; y <= 80; y += 5) prof.push(new THREE.Vector2(22 + 14 * Math.pow((y - 55) / 55, 2), y));
        const tower = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), new THREE.MeshStandardMaterial({ color: 0x77786f, roughness: 1, side: THREE.DoubleSide }));
        tower.position.set(-20, 0, -88);
        g.add(tower);
        // Ống dẫn & trạm biến áp
        box(g, 100, 2.5, 2.5, rustMat, 0, 20, -24);
        for (let i = 0; i < 6; i++) box(g, 4, 6, 4, dark, -50 + i * 9, 3, 34);

        g.position.set(x, 0, z);
        scene.add(g);
        addBoxCollider(x - 12, 13, z, 90, 26, 32);
        addBoxCollider(x + 50, 25, z, 34, 50, 30);
        addBoxCollider(x + 70, 20, z - 40, 8, 40, 8);
        addBoxCollider(x - 20, 40, z - 88, 56, 80, 56);
        reserve(x + 5, z - 30, 190, 190, 10);
        return beacon.material;
    }

    // ======================================================================
    // 15. CÁC CÔNG TRÌNH DÂN DỤNG KHÁC
    // ======================================================================
    function buildHospital(cx, cz) {
        const w = 70;
        const d = 24;
        const g = civicBlock(cx, cz, w, 22, d, 2, { win: { floors: 5, y0: 3.2, fh: 3.9, spacing: 3.6 } });
        box(g, 18, 0.5, 7, stdMat(0x2a3130), 0, 5.6, -d / 2 - 3.5);
        for (const px of [-8, 8]) for (const pz of [-d / 2 - 6.5]) box(g, 0.5, 5.6, 0.5, stdMat(0x77796f), px, 2.8, pz);
        box(g, 4, 3.4, 0.4, stdMat(0x1c2829), 0, 1.7, -d / 2 - 0.2);
        const cross = new THREE.Mesh(
            new THREE.PlaneGeometry(6, 6),
            new THREE.MeshBasicMaterial({ map: makeRedCrossTexture(), side: THREE.DoubleSide })
        );
        cross.position.set(0, 26, -d / 2 + 1);
        g.add(cross);
        box(g, 0.4, 5, 0.4, stdMat(0x3a3d39), 0, 23.3, -d / 2 + 1);
        signBoard(g, 'МЕДСАНЧАСТЬ №126', '#e4e1d4', '#8a2a24', 26, 0, 18.5, -d / 2 - 0.4, Math.PI);
        addCar(cx - 14, cz - 24, 0, 0xd8d4c2, { cross: true });
        addCar(cx + 14, cz - 24, Math.PI, 0xd8d4c2, { cross: true });
    }

    function buildSchool(cx, cz) {
        const main = civicBlock(cx - 10, cz, 46, 14, 18, 1, { win: { floors: 3, y0: 2.6, fh: 4.3, spacing: 3.6 } });
        civicBlock(cx + 28, cz - 12, 22, 9, 28, 3, { win: { floors: 2, y0: 2.6, fh: 4.2, spacing: 3.6 } });
        box(main, 6, 0.4, 3, stdMat(0x2a3130), 0, 4.2, -9 - 1.5);
        box(main, 3.2, 3.2, 0.4, stdMat(0x1c2829), 0, 1.6, -9 - 0.2);
        signBoard(main, 'СРЕДНЯЯ ШКОЛА №3', '#2c4852', '#e8e2cf', 20, 0, 12, -9 - 0.4, Math.PI);
        // Sân trường: cọc rào + giỏ bóng rổ + đồ chơi gỉ
        const wire = stdMat(0x454a46, { metalness: 0.6 });
        for (let fx = -18; fx <= 18; fx += 6) box(main, 0.14, 2.2, 0.14, wire, fx, 1.1, -22);
        cyl(main, 0.1, 0.1, 3.4, 6, wire, 12, 1.7, -17);
        box(main, 1.2, 0.8, 0.1, stdMat(0xcfcbb6), 12, 3.2, -17.4);
        // Mặt nạ phòng độc & vở bỏ lại (nhỏ)
        for (let i = 0; i < 8; i++) {
            L.rubble.push({ x: cx - 10 + rr(-4, 4), y: 0.15, z: cz - 12 + rr(-2, 2), sx: 0.35, sy: 0.25, sz: 0.45, ry: rr(0, 3), c: pick([0x4a5238, 0x6b6a52]) });
        }
    }

    function buildKindergarten(cx, cz) {
        const opt = { color: 0xa8a48a, win: { floors: 1, y0: 2.4, fh: 5, spacing: 3, winH: 1.5 } };
        const main = civicBlock(cx, cz, 34, 5, 12, 1, opt);
        civicBlock(cx - 23, cz - 3, 12, 5, 10, 2, { color: 0x8f9a86, win: { floors: 1, y0: 2.4, fh: 5, spacing: 3 } });
        civicBlock(cx + 23, cz - 3, 12, 5, 10, 3, { color: 0xb09a84, win: { floors: 1, y0: 2.4, fh: 5, spacing: 3 } });
        signBoard(main, 'ДЕТСКИЙ САД «ЗОЛОТОЙ КЛЮЧИК»', '#2c5a52', '#f0e7cf', 16, 0, 6.4, -6.3, Math.PI);
        box(main, 5, 0.3, 2.4, stdMat(0xb59428), 0, 3.4, -7.4);
        // Búp bê, mặt nạ phòng độc, gấu bông rải ở cửa
        for (let i = 0; i < 12; i++) {
            L.rubble.push({
                x: cx + rr(-6, 6), y: 0.18, z: cz - 8 + rr(-1.5, 1.5),
                sx: rr(0.25, 0.5), sy: rr(0.2, 0.5), sz: rr(0.2, 0.4), ry: rr(0, 3),
                c: pick([0x9c4a3a, 0xb59428, 0x4a5238, 0x6f7f8c, 0xcfcbb6])
            });
        }
    }

    function buildSupermarket(cx, cz) {
        const w = 48;
        const d = 26;
        const g = civicBlock(cx, cz, w, 9, d, 4, {});
        box(g, 40, 5, 0.3, stdMat(0x203236, { roughness: 0.3, metalness: 0.2 }), 0, 3.4, -d / 2 - 0.05);
        for (let i = -4; i <= 4; i++) box(g, 0.3, 5.2, 0.5, stdMat(0x5a5e58), i * 5, 3.4, -d / 2 - 0.15);
        box(g, 50, 0.5, 8, stdMat(0x2a3130), 0, 6.6, -d / 2 - 4);
        for (const px of [-22, -8, 8, 22]) box(g, 0.4, 6.6, 0.4, stdMat(0x77796f), px, 3.3, -d / 2 - 7.5);
        signBoard(g, 'ГАСТРОНОМ', '#7e241d', '#ece3cc', 22, 0, 8.4, -d / 2 - 0.6, Math.PI);
        signBoard(g, 'УНИВЕРМАГ • ПРИПЯТЬ', '#2c4852', '#e8e2cf', 30, 0, 11.4, 0, 0);
        facadeWindows(g, w, 9, d, 1, 4, { y0: 6.8, fh: 3, spacing: 6, sides: ['b', 'r', 'l'], winW: 2, winH: 1.2 });
        // Xe đẩy hàng rỉ sét
        for (let i = 0; i < 5; i++) {
            L.rubble.push({ x: cx + rr(-12, 12), y: 0.45, z: cz - d / 2 - 9 + rr(-1, 1), sx: 0.9, sy: 0.9, sz: 0.6, ry: rr(0, 3), c: 0x6b6f66 });
        }
    }

    function buildCafe(cx, cz) {
        const w = 26;
        const d = 14;
        const g = civicBlock(cx, cz, w, 6, d, 5, {});
        box(g, 22, 3.6, 0.3, stdMat(0x203236, { roughness: 0.3, metalness: 0.2 }), 0, 3, -d / 2 - 0.05);
        box(g, 32, 0.4, 7, stdMat(0x2a3130), 0, 6.5, -d / 2 - 2.5);
        for (const px of [-14, 14]) box(g, 0.35, 6.5, 0.35, stdMat(0x77796f), px, 3.25, -d / 2 - 5.5);
        signBoard(g, 'КАФЕ «ПРИПЯТЬ»', '#8c2920', '#f0e7cf', 16, 0, 8.2, -d / 2 - 0.4, Math.PI);
        for (let i = 0; i < 5; i++) {
            const tx = -10 + i * 5;
            cyl(g, 0.7, 0.7, 0.08, 10, stdMat(0x6b6f66), tx, 0.95, -d / 2 - 4);
            cyl(g, 0.06, 0.06, 0.9, 5, stdMat(0x454a46), tx, 0.45, -d / 2 - 4);
        }
    }

    function buildFireStation(cx, cz) {
        const w = 40;
        const d = 20;
        const g = civicBlock(cx, cz, w, 9, d, 3, { color: 0x8a5a48, win: { floors: 1, y0: 6.4, fh: 3, spacing: 4, winH: 1.3, sides: ['f', 'b', 'r', 'l'] } });
        for (const gx of [-12, 0, 12]) {
            box(g, 8, 6, 0.3, stdMat(0x7a2a22, { roughness: 0.8 }), gx, 3.2, -d / 2 - 0.1);
            for (let s = 0; s < 6; s++) box(g, 8, 0.08, 0.1, stdMat(0x3a1410), gx, 1 + s * 0.9, -d / 2 - 0.3);
        }
        const tower = box(g, 6, 24, 6, stdMat(0x8a5a48, { roughness: 0.92 }), 16, 12, 4);
        tower.castShadow = true;
        box(g, 7, 0.8, 7, stdMat(0x2a3130), 16, 24.4, 4);
        signBoard(g, 'ПОЖАРНАЯ ЧАСТЬ №2', '#7e241d', '#ece3cc', 22, -4, 8.8, -d / 2 - 0.4, Math.PI);
        addBoxCollider(cx + 16, 12, cz + 4, 6, 24, 6);
        addFireTruck(cx - 6, cz - 21, Math.PI / 2);
        addFireTruck(cx + 12, cz - 21, Math.PI / 2);
        for (let i = 0; i < 6; i++) L.barrels.push({ x: cx + 22 + rr(-1, 1), y: 0.55, z: cz - 8 + rr(-3, 3), c: pick([0x6b3a22, 0x4a5238, 0x5b5f57]) });
    }

    // ======================================================================
    // 16. TRANG TRÍ ĐƯỜNG PHỐ: sân chơi, ghế, trạm xe buýt, quảng trường
    // ======================================================================
    const animated = { swings: [], flags: [], glows: [] };

    function addPlayground(x, z) {
        const g = newGroup();
        const rust = stdMat(0x6b4a33, { roughness: 1 });
        const blue = stdMat(0x2f5a73, { roughness: 0.9 });
        const red = stdMat(0x8e3a2c, { roughness: 0.9 });
        const yellow = stdMat(0xb59428, { roughness: 0.9 });

        // Xích đu
        box(g, 6.4, 0.25, 0.25, rust, -5, 3.2, 0);
        for (const sx of [-8, -2]) {
            box(g, 0.2, 3.3, 0.2, rust, sx, 1.6, 0.9).rotation.x = 0.15;
            box(g, 0.2, 3.3, 0.2, rust, sx, 1.6, -0.9).rotation.x = -0.15;
        }
        for (const sx of [-6.4, -3.6]) {
            const pivot = new THREE.Group();
            pivot.position.set(sx, 3.2, 0);
            box(pivot, 0.04, 2.5, 0.04, rust, -0.3, -1.25, 0);
            box(pivot, 0.04, 2.5, 0.04, rust, 0.3, -1.25, 0);
            box(pivot, 0.8, 0.08, 0.3, pick([red, yellow]), 0, -2.5, 0);
            g.add(pivot);
            animated.swings.push({ pivot, phase: rnd() * 6 });
        }
        // Đu quay tròn
        cyl(g, 1.6, 1.6, 0.15, 12, blue, 4, 0.5, 0);
        cyl(g, 0.07, 0.07, 1.0, 5, rust, 4, 0.9, 0);
        for (let i = 0; i < 4; i++) {
            const a = (i * Math.PI) / 2;
            box(g, 1.5, 0.06, 0.06, rust, 4 + Math.cos(a) * 0.8, 1.2, Math.sin(a) * 0.8, -a);
        }
        // Tên lửa leo trèo
        cyl(g, 0.9, 0.9, 3.4, 8, red, 9, 1.7, 0);
        const nose = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.6, 8), yellow);
        nose.position.set(9, 4.2, 0);
        g.add(nose);
        for (const a of [0, 1.57, 3.14, 4.71]) box(g, 0.1, 1.4, 0.7, blue, 9 + Math.cos(a) * 1.1, 0.8, Math.sin(a) * 1.1);
        // Hố cát
        box(g, 3.2, 0.3, 3.2, rust, 0, 0.15, 3.2);
        box(g, 2.9, 0.32, 2.9, stdMat(0x9b8f6a, { roughness: 1 }), 0, 0.17, 3.2);

        g.position.set(x, 0, z);
        scene.add(g);
        addBoxCollider(x - 5, 1.65, z, 7.0, 3.3, 2.2);
        addBoxCollider(x + 9, 2, z, 2, 4, 2);
        reserve(x, z, 22, 12, 4);
    }

    function addBench(x, z, ry) {
        const b = newGroup();
        const wood = stdMat(0x5a4632, { roughness: 1 });
        const metal = stdMat(0x3b3f39, { roughness: 0.9 });
        box(b, 1.9, 0.1, 0.55, wood, 0, 0.5, 0);
        box(b, 1.9, 0.5, 0.08, wood, 0, 0.85, -0.25);
        box(b, 0.1, 0.5, 0.5, metal, -0.8, 0.25, 0);
        box(b, 0.1, 0.5, 0.5, metal, 0.8, 0.25, 0);
        b.position.set(x, 0.22, z);
        b.rotation.y = ry;
        scene.add(b);
    }

    function addBusStop(x, rz, side) {
        const s = newGroup();
        const z = rz + side * 11.3;
        const conc = stdMat(0x77796f, { roughness: 0.95 });
        const stopTex = makeBusStopTexture();
        box(s, 5, 2.4, 0.2, conc, 0, 1.2, -0.9);
        box(s, 0.2, 2.4, 1.6, conc, -2.4, 1.2, 0);
        box(s, 0.2, 2.4, 1.6, conc, 2.4, 1.2, 0);
        box(s, 5.4, 0.25, 2.0, stdMat(0x3a3d39), 0, 2.5, 0);
        box(s, 3.8, 0.1, 0.5, stdMat(0x5a4632), 0, 0.5, -0.5);
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.82), new THREE.MeshStandardMaterial({ map: stopTex, roughness: 0.8 }));
        panel.position.set(0, 1.7, -0.78);
        s.add(panel);
        s.position.set(x, 0.14, z);
        s.rotation.y = side > 0 ? Math.PI : 0;
        scene.add(s);
        addBoxCollider(x, 1.3, z, 5.2, 2.6, 2.0);
    }

    function addKiosk(x, z, ry, text) {
        const k = newGroup();
        box(k, 3.2, 2.6, 2.4, stdMat(0x5f7a6a, { roughness: 0.9 }), 0, 1.3, 0);
        box(k, 3.6, 0.25, 2.8, stdMat(0x8c2920), 0, 2.75, 0);
        box(k, 2.2, 1.0, 0.1, stdMat(0x121817), 0, 1.7, 1.25);
        box(k, 2.8, 0.15, 1.0, stdMat(0x8c2920), 0, 2.4, 1.7);
        const tex = makeRooftopSloganTexture(text, '#2c4852', '#e8e2cf');
        const sg = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.47), new THREE.MeshBasicMaterial({ map: tex }));
        sg.position.set(0, 3.1, 1.41);
        k.add(sg);
        k.position.set(x, 0.14, z);
        k.rotation.y = ry;
        scene.add(k);
        addBoxCollider(x, 1.4, z, 3.4, 2.8, 2.6);
    }

    function addFlagPole(x, z) {
        const pole = new THREE.Mesh(cylGeo(0.12, 0.18, 14, 6), stdMat(0x6b7068, { metalness: 0.5 }));
        pole.position.set(x, 7.2, z);
        scene.add(pole);
        const geo = new THREE.PlaneGeometry(3, 1.8, 6, 1);
        const flag = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x7e1f1a, roughness: 1, side: THREE.DoubleSide }));
        flag.position.set(x + 1.6, 12.6, z);
        scene.add(flag);
        const pos = geo.attributes.position;
        const base = [];
        for (let i = 0; i < pos.count; i++) base.push(pos.getX(i));
        animated.flags.push({ geo, base, phase: rnd() * 6 });
    }

    function addTrafficLight(x, z, rotY = 0) {
        const tl = newGroup();
        const poleMat = stdMat(0x454a45, { roughness: 0.85 });
        const boxMat = stdMat(0x262927, { roughness: 0.9 });
        cyl(tl, 0.11, 0.16, 6.5, 8, poleMat, 0, 3.25, 0);
        const arm = cyl(tl, 0.08, 0.08, 3.2, 6, poleMat, 1.5, 6.2, 0);
        arm.rotation.z = Math.PI / 2;
        box(tl, 0.55, 1.45, 0.45, boxMat, 2.8, 5.7, 0);
        const lens = [0x4a1410, 0x4a3f12, 0x153a1f];
        lens.forEach((c, i) => {
            const l = new THREE.Mesh(cylGeo(0.16, 0.16, 0.08, 8), stdMat(c, { roughness: 0.6 }));
            l.rotation.x = Math.PI / 2;
            l.position.set(2.8, 6.1 - i * 0.4, 0.25);
            tl.add(l);
        });
        tl.position.set(x, 0, z);
        tl.rotation.y = rotY;
        scene.add(tl);
    }

    function addWarningPost(x, z, rotY, mat) {
        const post = new THREE.Mesh(cylGeo(0.12, 0.16, 4.4, 8), stdMat(0x3b3f39, { roughness: 0.9 }));
        post.position.set(x, 2.2, z);
        scene.add(post);
        const board = new THREE.Mesh(boxGeo(2.2, 2.2, 0.14), mat);
        board.position.set(x, 3.6, z);
        board.rotation.y = rotY;
        scene.add(board);
        addBoxCollider(x, 2.2, z, 0.5, 4.4, 0.5);
    }

    function addLamp(x, z, ry) {
        const c = Math.cos(ry);
        const s = Math.sin(ry);
        L.lampPole.push({ x, y: 4.75, z });
        L.lampArm.push({ x: x + 1.1 * c, y: 9.3, z: z - 1.1 * s, ry, rz: -Math.PI / 2.4 });
        L.lampHead.push({ x: x + 2.2 * c, y: 9.55, z: z - 2.2 * s, ry });
    }

    // Quảng trường Lenin: lát đá, đài phun nước cạn, chậu hoa, đèn trang trí
    function buildPlaza() {
        const pave = pavingTexture();
        const geo = tiledPlane(PLAZA.w, PLAZA.d, 6);
        const plaza = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: pave, roughness: 0.95 }));
        plaza.position.set(PLAZA.x, 0.22, PLAZA.z);
        plaza.receiveShadow = true;
        scene.add(plaza);
        // Viền bê tông
        const edge = stdMat(0x5b5f57, { roughness: 0.95 });
        box(scene, PLAZA.w + 1, 0.22, 0.8, edge, PLAZA.x, 0.11, PLAZA.z - PLAZA.d / 2);
        box(scene, PLAZA.w + 1, 0.22, 0.8, edge, PLAZA.x, 0.11, PLAZA.z + PLAZA.d / 2);
        box(scene, 0.8, 0.22, PLAZA.d, edge, PLAZA.x - PLAZA.w / 2, 0.11, PLAZA.z);
        box(scene, 0.8, 0.22, PLAZA.d, edge, PLAZA.x + PLAZA.w / 2, 0.11, PLAZA.z);

        // Đài phun nước
        const fx = -1650;
        const fz = 1700;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(8.6, 0.55, 6, 36), stdMat(0x6f726a, { roughness: 0.95 }));
        ring.rotation.x = Math.PI / 2;
        ring.position.set(fx, 0.55, fz);
        scene.add(ring);
        const water = new THREE.Mesh(cylGeo(8.3, 8.3, 0.2, 28), stdMat(0x2f4a3f, { roughness: 0.3, metalness: 0.2 }));
        water.position.set(fx, 0.42, fz);
        scene.add(water);
        cyl(scene, 1.3, 1.7, 2.2, 10, stdMat(0x77796f), fx, 1.3, fz);
        cyl(scene, 0.5, 0.7, 2.2, 8, stdMat(0x77796f), fx, 3.3, fz);
        addBoxCollider(fx, 2, fz, 3.4, 4, 3.4);
        for (let i = 0; i < 9; i++) {
            const a = rr(0, 6.28);
            const r = rr(2, 7.6);
            L.decals.push({ x: fx + Math.cos(a) * r, y: 0.54, z: fz + Math.sin(a) * r, sx: rr(0.4, 1.0), sy: 1, sz: rr(0.4, 1.0), c: 0x4a6a3a });
        }

        // Ghế quanh đài phun
        for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI * 2) / 6 + 0.3;
            addBench(fx + Math.sin(a) * 14, fz + Math.cos(a) * 14, a + Math.PI);
        }
        // Chậu hoa dạng hàng rào
        for (let px = -1730; px <= -1570; px += 20) {
            if (Math.abs(px + 1650) < 12) continue;
            box(scene, 4, 0.9, 1.6, stdMat(0x77796f), px, 0.65, 1590);
            L.bushes.push({ x: px, y: 1.35, z: 1590, sx: 1.3, sy: 0.5, sz: 0.6, c: 0x4a5a38 });
        }
        // Mảng cỏ mọc qua các khe lát
        for (let i = 0; i < 140; i++) {
            const px = PLAZA.x + rr(-PLAZA.w / 2 + 3, PLAZA.w / 2 - 3);
            const pz = PLAZA.z + rr(-PLAZA.d / 2 + 3, PLAZA.d / 2 - 3);
            if (Math.hypot(px - fx, pz - fz) < 10) continue;
            L.decals.push({ x: px, y: 0.235, z: pz, sx: rr(0.5, 2.4), sy: 1, sz: rr(0.5, 2.4), c: pick([0x4a5a38, 0x3b4a2e, 0x5a6a3e, 0x6a6a3a]) });
        }
        // Cột cờ trước Cung Văn hóa
        for (const px of [-1700, -1680, -1620, -1600]) addFlagPole(px, 1748);
        // Đèn trang trí quanh quảng trường
        for (const lx of [-1725, -1575]) for (const lz of [1600, 1640, 1700, 1740]) addLamp(lx, lz, lx < -1650 ? 0 : Math.PI);
        // Bảng cổ động trên quảng trường
        const bb = newGroup();
        signBoard(bb, 'МИРНЫЙ АТОМ — В КАЖДЫЙ ДОМ', '#7e241d', '#ece3cc', 22, 0, 6.2, 0);
        for (const px of [-8, 8]) box(bb, 0.35, 5.2, 0.35, stdMat(0x3a3d39), px, 2.6, -0.1);
        bb.position.set(-1700, 0.22, 1612);
        scene.add(bb);
        addBoxCollider(-1700, 3, 1612, 22, 6, 1);
        reserve(PLAZA.x, PLAZA.z, PLAZA.w, PLAZA.d, 0);
    }

    // ======================================================================
    // 17. HẠ TẦNG: đường, vỉa hè, vạch kẻ, hố ga, đèn đường, cột điện
    // ======================================================================
    function buildRoadNetwork() {
        const roadH = new THREE.MeshStandardMaterial({ map: asphaltTexture(false), roughness: 1 });
        const roadV = new THREE.MeshStandardMaterial({ map: asphaltTexture(true), roughness: 1 });
        for (const rz of IZ) {
            const m = new THREE.Mesh(tiledPlane(1150, 18, 18), roadH);
            m.position.set(-1650, 0.06, rz);
            m.receiveShadow = true;
            scene.add(m);
        }
        for (const rx of IX) {
            const m = new THREE.Mesh(tiledPlane(18, 1100, 18), roadV);
            m.position.set(rx, 0.06, 1550);
            m.receiveShadow = true;
            scene.add(m);
        }

        // Vỉa hè
        const curbMat = stdMat(0x6f726a, { roughness: 0.95 });
        const paveMat = new THREE.MeshStandardMaterial({ map: pavingTexture(), roughness: 0.95 });
        for (const rz of IZ) {
            for (const s of [-1, 1]) {
                const zz = rz + s * 10.75;
                box(scene, 1150, 0.14, 3.5, curbMat, -1650, 0.07, zz);
                const top = new THREE.Mesh(tiledPlane(1150, 3.5, 3.5), paveMat);
                top.position.set(-1650, 0.145, zz);
                scene.add(top);
            }
        }
        for (const rx of IX) {
            for (const s of [-1, 1]) {
                const xx = rx + s * 10.75;
                box(scene, 3.5, 0.14, 1100, curbMat, xx, 0.07, 1550);
                const top = new THREE.Mesh(tiledPlane(3.5, 1100, 3.5), paveMat);
                top.position.set(xx, 0.145, 1550);
                scene.add(top);
            }
        }

        // Mảng nhựa phủ ngã tư (che vỉa hè chạy xuyên)
        const patchA = new THREE.InstancedMesh(tiledPlane(18, 25, 18), roadV, IX.length * IZ.length);
        const patchB = new THREE.InstancedMesh(tiledPlane(25, 18, 18), roadH, IX.length * IZ.length);
        const dm = new THREE.Object3D();
        let pi = 0;
        for (const rx of IX) {
            for (const rz of IZ) {
                dm.position.set(rx, 0.17, rz);
                dm.updateMatrix();
                patchA.setMatrixAt(pi, dm.matrix);
                patchB.setMatrixAt(pi, dm.matrix);
                pi++;
            }
        }
        scene.add(patchA, patchB);

        // Vạch qua đường (zebra) ở 4 nhánh mỗi ngã tư
        for (const rx of IX) {
            for (const rz of IZ) {
                for (const sg of [-1, 1]) {
                    for (let k = 0; k < 12; k++) {
                        const off = -7.7 + k * 1.4;
                        L.crosswalk.push({ x: rx + sg * 15, y: 0.18, z: rz + off });
                        L.crosswalk.push({ x: rx + off, y: 0.18, z: rz + sg * 15, ry: Math.PI / 2 });
                    }
                }
            }
        }
        // Vạch tim đường đứt đoạn (bỏ qua vùng ngã tư)
        for (const rz of IZ) {
            for (let sx = -2200; sx <= -1100; sx += 24) {
                if (IX.some((ix) => Math.abs(sx - ix) < 22)) continue;
                L.dashH.push({ x: sx, y: 0.075, z: rz });
            }
        }
        for (const rx of IX) {
            for (let sz = 1020; sz <= 2080; sz += 24) {
                if (IZ.some((iz) => Math.abs(sz - iz) < 22)) continue;
                L.dashV.push({ x: rx, y: 0.075, z: sz });
            }
        }
        // Nắp cống & ổ gà & cỏ mọc kẽ nứt
        for (let i = 0; i < 70; i++) {
            const horiz = rnd() < 0.5;
            const x = horiz ? rr(-2200, -1100) : pick(IX) + rr(-6, 6);
            const z = horiz ? pick(IZ) + rr(-6, 6) : rr(1020, 2080);
            L.manholes.push({ x, y: 0.09, z });
        }
        for (let i = 0; i < 100; i++) {
            const horiz = rnd() < 0.5;
            const x = horiz ? rr(-2200, -1100) : pick(IX) + rr(-7, 7);
            const z = horiz ? pick(IZ) + rr(-7, 7) : rr(1020, 2080);
            L.potholes.push({ x, y: 0.085, z, sx: rr(0.5, 1.8), sy: 1, sz: rr(0.5, 1.4) });
        }
        const greens = [0x4f6a3a, 0x5a7a3e, 0x6a7a3a, 0x7a7a3a, 0x3f5a30];
        let t = 0;
        let tries = 0;
        while (t < 700 && tries < 2500) {
            tries++;
            const horiz = rnd() < 0.5;
            let x;
            let z;
            if (horiz) {
                x = rr(-2200, -1100);
                z = pick(IZ) + pick([-1, 1]) * rr(8.5, 12.4);
            } else {
                x = pick(IX) + pick([-1, 1]) * rr(8.5, 12.4);
                z = rr(1020, 2080);
            }
            if (x > PLAZA.x - PLAZA.w / 2 && x < PLAZA.x + PLAZA.w / 2 && z > PLAZA.z - PLAZA.d / 2 && z < PLAZA.z + PLAZA.d / 2) continue;
            const s = rr(0.5, 1.8);
            L.tufts.push({ x, y: 0.55 * s, z, sx: s, sy: s, sz: s, ry: rr(0, 3), c: pick(greens) });
            t++;
        }
        // Đèn đường dọc các phố
        for (const rz of IZ) {
            for (let sx = -2200; sx <= -1100; sx += 55) {
                if (IX.some((ix) => Math.abs(sx - ix) < 20)) continue;
                if (sx > PLAZA.x - 90 && sx < PLAZA.x + 90 && rz > 1570 && rz < 1780) continue;
                if (rnd() > 0.82) continue;
                addLamp(sx, rz + 11, Math.PI / 2);
                if (rnd() > 0.3) addLamp(sx + 27, rz - 11, -Math.PI / 2);
            }
        }
        for (const rx of IX) {
            for (let sz = 1020; sz <= 2080; sz += 55) {
                if (IZ.some((iz) => Math.abs(sz - iz) < 20)) continue;
                if (Math.abs(rx + 1650) < 5 && sz > 1570 && sz < 1780) continue;
                if (rnd() > 0.82) continue;
                addLamp(rx + 11, sz, Math.PI);
                if (rnd() > 0.3) addLamp(rx - 11, sz + 27, 0);
            }
        }
    }

    function buildPowerLines() {
        const poleMat = stdMat(0x7a6f5b, { roughness: 1 });
        const arm = stdMat(0x4a3f2f, { roughness: 1 });
        const pts = [];
        for (const px of [-2128, -1172]) {
            const tops = [];
            for (let z = 1030; z <= 2070; z += 52) {
                const p = newGroup();
                cyl(p, 0.22, 0.3, 11, 8, poleMat, 0, 5.5, 0);
                box(p, 3.4, 0.2, 0.2, arm, 0, 10.4, 0);
                for (const ox of [-1.4, 0, 1.4]) cyl(p, 0.07, 0.07, 0.4, 5, stdMat(0x2a2a28), ox, 10.7, 0);
                p.position.set(px, 0, z);
                scene.add(p);
                tops.push(z);
            }
            for (let i = 0; i < tops.length - 1; i++) {
                if (rnd() < 0.12) continue;
                for (const ox of [-1.4, 0, 1.4]) {
                    for (let s = 0; s < 6; s++) {
                        const t0 = s / 6;
                        const t1 = (s + 1) / 6;
                        const y0 = 10.7 - 1.2 * Math.sin(Math.PI * t0);
                        const y1 = 10.7 - 1.2 * Math.sin(Math.PI * t1);
                        pts.push(px + ox, y0, tops[i] + (tops[i + 1] - tops[i]) * t0, px + ox, y1, tops[i] + (tops[i + 1] - tops[i]) * t1);
                    }
                }
            }
        }
        const lg = new THREE.BufferGeometry();
        lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
        const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x151515 }));
        lines.frustumCulled = false;
        scene.add(lines);
    }

    // ======================================================================
    // 18. THIÊN NHIÊN: rừng mọc xâm lấn thành phố
    // ======================================================================
    function isClearSpot(x, z, shrink = 0) {
        for (const rz of IZ) if (Math.abs(z - rz) < 15) return false;
        for (const rx of IX) if (Math.abs(x - rx) < 15) return false;
        for (const [rx, rz, hw, hd] of reserved) {
            if (Math.abs(x - rx) < hw - shrink && Math.abs(z - rz) < hd - shrink) return false;
        }
        return true;
    }

    function buildForest() {
        const brownT = [];
        const whiteT = [];
        const cones = [];
        const crowns = [];
        const branches = [];
        let placed = 0;
        let tries = 0;
        while (placed < 340 && tries < 3500) {
            tries++;
            const x = -2345 + rnd() * 1380;
            const z = 965 + rnd() * 1200;
            if (!isClearSpot(x, z)) continue;
            const kind = rnd();
            const sc = 0.8 + rnd() * 0.7;
            let ht;
            if (kind < 0.38) {
                ht = 10 * sc;
                brownT.push({ x, y: 3.5 * sc, z, sx: sc, sy: sc, sz: sc, c: 0x4d4538 });
                [[5.0, 1.0], [7.0, 0.78], [8.8, 0.55]].forEach(([cy, cs]) => {
                    cones.push({ x, y: cy * sc, z, sx: sc * cs, sy: sc * cs, sz: sc * cs, ry: rr(0, 3), c: pick([0x2f4430, 0x354d33, 0x2a3d2c]) });
                });
            } else if (kind < 0.68) {
                ht = 10 * sc;
                whiteT.push({ x, y: 4 * sc, z, sx: sc, sy: sc, sz: sc, c: pick([0xcfc9b8, 0xbdb8a6]) });
                for (let k = 0; k < 2; k++) {
                    crowns.push({ x: x + rr(-0.7, 0.7), y: (7.2 + k * 1.6) * sc, z: z + rr(-0.7, 0.7), sx: 2.3 * sc, sy: 2.0 * sc, sz: 2.3 * sc, c: pick([0x5d7a3f, 0x6b7f3d, 0x7d7f3a, 0x8a8a3a]) });
                }
            } else if (kind < 0.9) {
                ht = 8.6 * sc;
                brownT.push({ x, y: 3 * sc, z, sx: sc, sy: sc, sz: sc, c: 0x4d4538 });
                crowns.push({ x, y: 6.4 * sc, z, sx: 2.9 * sc, sy: 2.7 * sc, sz: 2.9 * sc, c: pick([0x384a34, 0x3f5638, 0x2f4230]) });
            } else {
                ht = 7 * sc;
                brownT.push({ x, y: 3.2 * sc, z, sx: sc, sy: sc, sz: sc, c: 0x3a342b });
                for (let k = 0; k < 3; k++) {
                    branches.push({ x, y: (4.6 + k * 0.9) * sc, z, ry: rr(0, 6.28), rz: pick([-1, 1]) * rr(0.7, 1.1), sx: sc, sy: sc * rr(0.7, 1.2), sz: sc });
                }
            }
            addBoxCollider(x, ht / 2, z, 1.2, ht, 1.2);
            placed++;
        }
        const wood = stdMat(0xffffff, { roughness: 1 });
        flushInstanced(cylGeo(0.22, 0.4, 7, 6), wood, brownT, true);
        flushInstanced(cylGeo(0.16, 0.26, 8, 6), wood, whiteT, true);
        flushInstanced(new THREE.ConeGeometry(2.6, 4.6, 7), stdMat(0xffffff, { roughness: 1 }), cones, true);
        flushInstanced(new THREE.IcosahedronGeometry(1, 1), stdMat(0xffffff, { roughness: 1 }), crowns, true);
        flushInstanced(boxGeo(0.14, 2.2, 0.14), wood, branches, false);

        // Bụi rậm bám sát chân tường
        let b = 0;
        let bt = 0;
        while (b < 300 && bt < 2000) {
            bt++;
            const x = -2345 + rnd() * 1380;
            const z = 965 + rnd() * 1200;
            if (!isClearSpot(x, z, 6)) continue;
            const s = rr(0.9, 2.1);
            L.bushes.push({ x, y: 0.5 * s, z, sx: s * 1.2, sy: s * 0.7, sz: s, ry: rr(0, 3), c: pick([0x3b4a2e, 0x4a5a38, 0x56693a, 0x6a6a38]) });
            b++;
        }
        // Gỗ mục
        for (let i = 0; i < 24; i++) {
            const x = -2345 + rnd() * 1380;
            const z = 965 + rnd() * 1200;
            if (!isClearSpot(x, z, 4)) continue;
            L.rubble.push({ x, y: 0.25, z, sx: rr(3, 6), sy: 0.5, sz: 0.5, ry: rr(0, 3), c: 0x4d4538 });
        }
    }

    // ======================================================================
    // 19. ĐIỂM TƯƠNG TÁC
    // ======================================================================
    function addInteractablePoint(x, y, z, type, label) {
        const marker = new THREE.Mesh(boxGeo(2.4, 2.4, 1.2), stdMat(0x293d34, { roughness: 0.8 }));
        marker.position.set(x, y, z);
        marker.userData = { type, label };
        scene.add(marker);
        interactables.push(marker);
        addBoxCollider(x, y, z, 2.4, 2.4, 1.2);
        // Đèn hiệu nhấp nháy (không nằm trong danh sách interactables)
        const glowMat = new THREE.MeshBasicMaterial({ color: 0xb8d84a });
        const glow = new THREE.Mesh(boxGeo(1.4, 0.12, 0.8), glowMat);
        glow.position.set(x, y + 1.4, z);
        scene.add(glow);
        animated.glows.push({ mat: glowMat, phase: rnd() * 6 });
    }

    // ======================================================================
    // 20. DỰNG THÀNH PHỐ
    // ======================================================================
    function buildPripyatDistrict() {
        const ground = new THREE.Mesh(
            new THREE.PlaneGeometry(1450, 1250),
            new THREE.MeshStandardMaterial({ color: 0x4f5646, roughness: 1 })
        );
        ground.rotation.x = -Math.PI / 2;
        ground.position.set(-1650, 0.01, 1550);
        ground.receiveShadow = true;
        scene.add(ground);

        buildRoadNetwork();
        buildPlaza();

        // Địa danh lịch sử
        buildEnergetikPalace(-1650, 1772);
        buildPolissyaHotel(-1745, 1665);
        buildAzurePool(-1555, 1665);
        buildLiquidatorsMonument(-1650, 1618);
        buildPripyatEntranceStele(-1650, 1095);
        buildExclusionCheckpoint(-1650, 1345);
        const park = buildAmusementPark(-1650, 1575);
        const beaconMat = addRadioTower(-2185, 2040);

        // Công trình dân dụng mới
        buildHospital(-1987, 1380);
        buildKindergarten(-1762, 1385);
        buildSupermarket(-1537, 1385);
        buildSchool(-1312, 1385);
        buildFireStation(-1987, 1590);
        buildCafe(-1520, 1590);
        buildStadium(-1312, 1587);
        const nppBeacon = buildNuclearPlant(-1040, 1230);

        // 16 khối chung cư gốc + 6 khối thấp tầng bổ sung
        let seed = 0;
        const blocks = [
            [-2030, 1870, 62, 88, 24, 9, null],
            [-1790, 1870, 54, 72, 20, 8, 'МИР • ТРУД • МАЙ'],
            [-1510, 1870, 64, 84, 22, 9, 'СЛАВА ТРУДУ'],
            [-1320, 1870, 58, 82, 22, 9, null],
            [-2030, 1660, 72, 105, 30, 11, null],
            [-1835, 1660, 48, 76, 22, 8, null],
            [-1465, 1660, 50, 86, 24, 9, null],
            [-1320, 1660, 58, 90, 25, 10, null],
            [-2030, 1450, 66, 80, 24, 9, null],
            [-1820, 1450, 50, 68, 20, 8, null],
            [-1480, 1450, 58, 92, 24, 10, null],
            [-1320, 1450, 62, 88, 26, 10, null],
            [-2030, 1240, 58, 74, 22, 8, null],
            [-1790, 1240, 70, 98, 28, 10, null],
            [-1550, 1240, 62, 84, 25, 9, null],
            [-1320, 1240, 54, 70, 20, 8, null],
            [-2000, 2025, 70, 45, 16, 5, 'СЛАВА КПСС'],
            [-1800, 2025, 60, 45, 16, 5, null],
            [-1500, 2025, 60, 45, 16, 5, 'МИРУ — МИР!'],
            [-1300, 2025, 60, 45, 16, 5, null],
            [-2000, 1050, 66, 45, 16, 5, null],
            [-1330, 1050, 66, 45, 16, 5, 'НАШ ГОРОД — НАШ ДОМ']
        ];
        blocks.forEach((v) => makePripyatBuilding(v[0], v[1], v[2], v[3], v[4], v[5], seed++, v[6]));

        // Tường cổng phía Bắc + trụ cổng + biển (đã sửa hướng nhìn vào trong thành phố)
        const landmark = new THREE.Mesh(boxGeo(92, 28, 10), stdMat(0x727368, { roughness: 0.95 }));
        landmark.position.set(-1650, 14, 2095);
        scene.add(landmark);
        addBoxCollider(-1650, 14, 2095, 92, 28, 10);
        for (const px of [-1650 - 48, -1650 + 48]) {
            box(scene, 6, 34, 12, stdMat(0x6a6d63), px, 17, 2095);
            addBoxCollider(px, 17, 2095, 6, 34, 12);
        }
        const gateStar = new THREE.Mesh(starGeometry(3.2, 0.8), stdMat(0x9e2a22, { roughness: 0.7 }));
        gateStar.position.set(-1650, 30.5, 2089.6);
        gateStar.rotation.y = Math.PI;
        scene.add(gateStar);
        const signTex = createSignTexture('ПРИПЯТЬ / PRIPYAT', '#2e3631', '#e6e2cf', 'ЗОНА ОТЧУЖДЕНИЯ • KHU VỰC CẤM ☢️');
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(44, 10), new THREE.MeshBasicMaterial({ map: signTex }));
        sign.position.set(-1650, 10, 2089.5);
        sign.rotation.y = Math.PI;
        scene.add(sign);
        reserve(-1650, 2095, 110, 16, 4);

        // Biển cảnh báo phóng xạ & СТОП (rải cả vành đai khu vực)
        const radMat = new THREE.MeshStandardMaterial({ map: makeWarningSignTexture('radiation'), roughness: 0.75 });
        const stopMat = new THREE.MeshStandardMaterial({ map: makeWarningSignTexture('stop'), roughness: 0.75 });
        addWarningPost(-1639, 1348, 0, stopMat);
        addWarningPost(-1661, 1348, 0, radMat);
        addWarningPost(-1638, 1112, 0, radMat);
        addWarningPost(-1885, 1540, Math.PI / 2, radMat);
        addWarningPost(-1415, 1540, -Math.PI / 2, radMat);
        addWarningPost(-1638, 1755, Math.PI, stopMat);
        for (let zz = 1040; zz <= 2140; zz += 180) {
            addWarningPost(-2330, zz, Math.PI / 2, radMat);
            addWarningPost(-970, zz, -Math.PI / 2, radMat);
        }
        for (let xx = -2250; xx <= -1050; xx += 200) addWarningPost(xx, 975, 0, stopMat);

        // Đèn giao thông gỉ sét tại ngã tư chính
        for (const ix of [-1875, -1650, -1425]) {
            for (const iz of [1335, 1540, 1745]) {
                addTrafficLight(ix - 10, iz - 10, 0);
                addTrafficLight(ix + 10, iz + 10, Math.PI);
            }
        }

        // Trạm xe buýt, quầy báo, sân chơi
        [[-1990, 1540, 1], [-1390, 1540, -1], [-1760, 1335, -1], [-1540, 1335, -1], [-1760, 1950, 1], [-1540, 1745, -1]].forEach(([bx, brz, bs]) => addBusStop(bx, brz, bs));
        addKiosk(-1900, 1561, Math.PI, 'ГАЗЕТЫ • ЖУРНАЛЫ');
        addKiosk(-1450, 1749, 0, 'КВАС');
        addKiosk(-1700, 1325, 0, 'МОРОЖЕНОЕ');
        [[-1965, 1800], [-1760, 1790], [-1560, 1800], [-1330, 1790], [-1950, 1300], [-1490, 1290]].forEach(([px, pz]) => addPlayground(px, pz));
        // Ghế dài dọc vỉa hè
        for (let i = 0; i < 18; i++) {
            const rz = pick(IZ);
            const sd = pick([-1, 1]);
            const bx = rr(-2150, -1150);
            if (IX.some((ix) => Math.abs(bx - ix) < 22)) continue;
            if (bx > PLAZA.x - 90 && bx < PLAZA.x + 90 && rz > 1570 && rz < 1780) continue;
            addBench(bx, rz + sd * 11.6, sd > 0 ? Math.PI : 0);
        }

        scatterVehicles();
        buildPowerLines();
        buildForest();

        // Hàng thùng phuy, đá vụn ở công trường bỏ dở gần КПП
        for (let i = 0; i < 8; i++) L.barrels.push({ x: -1700 + rr(-6, 6), y: 0.55, z: 1325 + rr(-4, 4), c: pick([0x6b3a22, 0x4a5238, 0x5b5f57]) });

        // Gom tất cả vật thể lặp thành InstancedMesh
        const white = (r = 1) => stdMat(0xffffff, { roughness: r });
        flushInstanced(boxGeo(1, 1, 1), white(1), L.rubble, true);
        flushInstanced(cylGeo(0.45, 0.45, 1.1, 8), white(0.8), L.barrels, true);
        flushInstanced(new THREE.ConeGeometry(0.22, 1.1, 5), white(1), L.tufts);
        flushInstanced(new THREE.IcosahedronGeometry(1, 0), white(1), L.bushes, true);
        flushInstanced(new THREE.SphereGeometry(0.18, 5, 4), white(0.8), L.flowers);
        const flat = (w, d) => {
            const g = new THREE.PlaneGeometry(w, d);
            g.rotateX(-Math.PI / 2);
            return g;
        };
        const disc = new THREE.CircleGeometry(1, 10);
        disc.rotateX(-Math.PI / 2);
        flushInstanced(disc, white(1), L.decals);
        flushInstanced(flat(4, 0.7), stdMat(0xcfcbb6, { roughness: 1 }), L.crosswalk.filter((c) => !c.ry));
        flushInstanced(flat(0.7, 4), stdMat(0xcfcbb6, { roughness: 1 }), L.crosswalk.filter((c) => c.ry));
        flushInstanced(flat(10, 0.35), stdMat(0x8f8c7d, { roughness: 0.95 }), L.dashH);
        flushInstanced(flat(0.35, 10), stdMat(0x8f8c7d, { roughness: 0.95 }), L.dashV);
        const mh = new THREE.CircleGeometry(0.55, 14);
        mh.rotateX(-Math.PI / 2);
        flushInstanced(mh, stdMat(0x1a1c1b, { roughness: 0.6, metalness: 0.5 }), L.manholes);
        flushInstanced(disc, stdMat(0x131514, { roughness: 1 }), L.potholes);
        const lampMat = stdMat(0x4d524c, { roughness: 0.85 });
        flushInstanced(cylGeo(0.14, 0.24, 9.5, 8), lampMat, L.lampPole, true);
        flushInstanced(cylGeo(0.08, 0.1, 2.6, 6), lampMat, L.lampArm);
        flushInstanced(boxGeo(0.9, 0.28, 0.45), stdMat(0x767b72, { roughness: 0.7 }), L.lampHead);

        // Interactable gốc
        addInteractablePoint(-1662, 1.4, 1345, 'pripyat_gate', '☢️ Trạm kiểm soát КПП Pripyat (Vùng cấm 30km)');
        addInteractablePoint(-1650, 1.4, 1102, 'pripyat_stele', '🏛️ Bia cửa ngõ thành phố Pripyat (Thành lập 1970)');
        addInteractablePoint(-1650, 1.4, 1752, 'pripyat_palace', '🎭 Cung Văn hóa Energetik (ДК «Энергетик»)');
        addInteractablePoint(-1650, 1.4, 1548, 'pripyat_ferris', '🎡 Vòng đu quay Công viên Pripyat (Chưa từng khai trương)');
        addInteractablePoint(-1650, 1.4, 1608, 'pripyat_monument', '🕯️ Đài tưởng niệm Lực lượng Thanh lý & Cứu hỏa 1986');
        // Interactable mới
        addInteractablePoint(-1745, 1.4, 1690, 'pripyat_hotel', '🏨 Khách sạn «Полесье» (Polissya) — mái nhà nổi tiếng nhìn ra nhà máy điện');
        addInteractablePoint(-1555, 1.4, 1692, 'pripyat_pool', '🏊 Bể bơi «Лазурный» (Azure) — nơi các nhà thanh lý từng tập luyện');
        addInteractablePoint(-1650, 1.4, 1686, 'pripyat_fountain', '⛲ Đài phun nước cạn khô giữa quảng trường trung tâm');
        addInteractablePoint(-1614, 1.4, 1565, 'pripyat_bumper', '🚗 Sân xe điện đụng — chiếc xe bị bỏ lại từ 1986');
        addInteractablePoint(-1987, 1.4, 1360, 'pripyat_hospital', '🏥 Bệnh viện số 126 (Медсанчасть №126) — nơi các lính cứu hỏa được đưa tới');
        addInteractablePoint(-1743, 1.4, 1370, 'pripyat_kindergarten', '🧸 Nhà trẻ «Золотой ключик» — búp bê và mặt nạ phòng độc');
        addInteractablePoint(-1537, 1.4, 1363, 'pripyat_supermarket', '🛒 Gian hàng Gastronom Pripyat');
        addInteractablePoint(-1312, 1.4, 1362, 'pripyat_school', '🏫 Trường trung học số 3 Pripyat');
        addInteractablePoint(-1312, 1.4, 1628, 'pripyat_stadium', '⚽ Sân vận động «Авангард» — cỏ đã mọc thành rừng');
        addInteractablePoint(-1987, 1.4, 1572, 'pripyat_firestation', '🚒 Trạm cứu hỏa số 2 — nơi đội 6 lính cứu hỏa xuất phát đêm 26/4');
        addInteractablePoint(-1520, 1.4, 1576, 'pripyat_cafe', '☕ Quán cà phê «Припять»');
        addInteractablePoint(-1170, 1.4, 1230, 'pripyat_npp', '☢️ Nhà máy điện hạt nhân Chernobyl — Tổ máy 4 (nhìn từ xa)');

        return { park, beaconMat, nppBeacon };
    }

    // Tháp phát thanh có đèn chớp đỏ
    function addRadioTower(x, z) {
        const tower = newGroup();
        const metalMat = stdMat(0x6b7068, { metalness: 0.5, roughness: 0.6 });
        cyl(tower, 1.6, 3.2, 6, 4, metalMat, 0, 3, 0);
        cyl(tower, 0.55, 1.4, 52, 4, metalMat, 0, 32, 0);
        cyl(tower, 0.14, 0.4, 18, 8, metalMat, 0, 67, 0);
        for (let k = 0; k < 6; k++) {
            const ring = box(tower, 3.2 - k * 0.4, 0.2, 0.2, metalMat, 0, 14 + k * 8, 0);
            ring.rotation.y = k * 0.5;
        }
        const beaconMat = new THREE.MeshBasicMaterial({ color: 0xe03c28 });
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.85, 10, 10), beaconMat);
        beacon.position.y = 76.5;
        tower.add(beacon);
        tower.position.set(x, 0, z);
        scene.add(tower);
        addBoxCollider(x, 3, z, 6.4, 6, 6.4);
        reserve(x, z, 14, 14, 4);
        return beaconMat;
    }

    const { park, beaconMat, nppBeacon } = buildPripyatDistrict();

    
    // ======================================================================
    // 22. VÒNG LẶP CẬP NHẬT
    // ======================================================================
    let elapsed = 0;
    const pripyatFog = new THREE.FogExp2(0x6e786c, 0.0042);

    return {
        update(dt = 0.016, playerPos = null) {
            elapsed += dt;

            // Vòng đu quay lắc nhẹ theo gió, cabin luôn thẳng đứng
            if (park?.wheelGroup) {
                const rot = Math.sin(elapsed * 0.35) * 0.06;
                park.wheelGroup.rotation.z = rot;
                park.pods.forEach((p) => {
                    p.rotation.z = -rot;
                });
            }
            if (park?.carousel) park.carousel.rotation.y = Math.sin(elapsed * 0.2) * 0.35;
            if (park?.swingTop) {
                park.swingTop.rotation.y = elapsed * 0.08;
                park.swingChairs.forEach((c, i) => {
                    c.rotation.z = Math.sin(elapsed * 0.9 + i) * 0.04;
                });
            }
            // Đèn báo nhà máy / tháp phát thanh
            const blink = Math.sin(elapsed * 4.5) > 0;
            if (beaconMat) beaconMat.color.setHex(blink ? 0xf03824 : 0x4a1410);
            if (nppBeacon) nppBeacon.color.setHex(Math.sin(elapsed * 2.2) > 0 ? 0xf03824 : 0x4a1410);

            animated.swings.forEach((s) => {
                s.pivot.rotation.x = Math.sin(elapsed * 0.6 + s.phase) * 0.1;
            });
            animated.glows.forEach((gl) => {
                const k = 0.5 + 0.5 * Math.sin(elapsed * 2 + gl.phase);
                gl.mat.color.setRGB(0.45 + 0.3 * k, 0.65 + 0.25 * k, 0.12 + 0.1 * k);
            });
            animated.flags.forEach((f) => {
                const pos = f.geo.attributes.position;
                for (let i = 0; i < pos.count; i++) {
                    const bx = f.base[i];
                    pos.setZ(i, Math.sin(bx * 3 + elapsed * 2.5 + f.phase) * 0.18 * ((bx + 1.5) / 3));
                }
                pos.needsUpdate = true;
            });}};}