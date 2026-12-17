const modelCache = new Map();

export async function load3MAModel(THREE, modelUrl, textureUrl = null) {
    const cacheKey = `${modelUrl}|${textureUrl || ''}`;
    if (modelCache.has(cacheKey)) return (await modelCache.get(cacheKey)).clone(true);
    const modelPromise = build3MAModel(THREE, modelUrl, textureUrl);
    modelCache.set(cacheKey, modelPromise);
    try { return (await modelPromise).clone(true); }
    catch (error) { modelCache.delete(cacheKey); throw error; }
}

async function build3MAModel(THREE, modelUrl, textureUrl) {
    const response = await fetch(modelUrl);
    if (!response.ok) throw new Error(`HTTP ${response.status} khi tải ${modelUrl}`);
    const data = await response.json();
    if (!Array.isArray(data.meshes) || data.meshes.length === 0) throw new Error(`Model không có mesh: ${modelUrl}`);
    const root = new THREE.Group();
    root.name = data.fileName || modelUrl.split('/').pop();
    root.userData.staticChunk = /tree/i.test(root.name);
    const texture = textureUrl ? await new Promise((resolve, reject) => {
        new THREE.TextureLoader().load(textureUrl, resolve, undefined, reject);
    }) : null;
    if (texture) {
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.needsUpdate = true;
    }
    let globalMin = new THREE.Vector3(Infinity, Infinity, Infinity);
    let globalMax = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    const builtMeshes = [];
    for (const source of data.meshes) {
        const positions = source._positions || [];
        const indices = source._posIndexis || [];
        if (positions.length < 9 || indices.length < 3) continue;
        const precision = Number(source.preciseFactor) || 10000;
        const expandedPositions = [];
        const expandedNormals = [];
        const expandedUvs = [];
        const expandedColors = [];
        const hasNormals = Array.isArray(source._normals) && source._normals.length >= indices.length * 3;
        const hasUvs = source.hasUVs && Array.isArray(source._uvs) && source._uvs.length >= indices.length * 2;
        const colors = Array.isArray(source._colorsHtml) ? source._colorsHtml : [];
        for (let i = 0; i < indices.length; i++) {
            const vertexIndex = Number(indices[i]);
            const p = vertexIndex * 3;
            if (!Number.isInteger(vertexIndex) || p < 0 || p + 2 >= positions.length) continue;
            const x = positions[p] / precision;
            const y = positions[p + 1] / precision;
            const z = positions[p + 2] / precision;
            expandedPositions.push(x, y, z);
            globalMin.min(new THREE.Vector3(x, y, z));
            globalMax.max(new THREE.Vector3(x, y, z));
            if (hasNormals) {
                expandedNormals.push(source._normals[i * 3] / 10000, source._normals[i * 3 + 1] / 10000, source._normals[i * 3 + 2] / 10000);
            }
            if (hasUvs) expandedUvs.push(source._uvs[i * 2] / 10000, source._uvs[i * 2 + 1] / 10000);
            if (colors.length > i && typeof colors[i] === 'string' && /^[0-9a-fA-F]{6}$/.test(colors[i])) {
                const color = new THREE.Color(`#${colors[i]}`);
                expandedColors.push(color.r, color.g, color.b);
            } else if (colors.length) expandedColors.push(1, 1, 1);
        }
        if (expandedPositions.length < 9) continue;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(expandedPositions, 3));
        if (hasNormals) geometry.setAttribute('normal', new THREE.Float32BufferAttribute(expandedNormals, 3));
        else geometry.computeVertexNormals();
        if (hasUvs && expandedUvs.length === (expandedPositions.length / 3) * 2) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(expandedUvs, 2));
        if (expandedColors.length === expandedPositions.length) geometry.setAttribute('color', new THREE.Float32BufferAttribute(expandedColors, 3));
        geometry.computeBoundingBox();
        const material = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            vertexColors: expandedColors.length === expandedPositions.length,
            map: texture && geometry.getAttribute('uv') ? texture : null,
            roughness: 0.86,
            metalness: 0,
            side: THREE.DoubleSide
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        root.add(mesh);
        builtMeshes.push(mesh);
    }
    if (!builtMeshes.length) throw new Error(`Không đọc được dữ liệu mesh: ${modelUrl}`);
    const size = globalMax.clone().sub(globalMin);
    const centerX = (globalMin.x + globalMax.x) / 2;
    const centerZ = (globalMin.z + globalMax.z) / 2;
    for (const mesh of builtMeshes) {
        const attr = mesh.geometry.getAttribute('position');
        for (let i = 0; i < attr.count; i++) {
            attr.setXYZ(i, attr.getX(i) - centerX, attr.getY(i) - globalMin.y, attr.getZ(i) - centerZ);
        }
        attr.needsUpdate = true;
        mesh.geometry.computeBoundingBox();
        mesh.geometry.computeBoundingSphere();
    }
    root.userData.modelSize = { x: size.x, y: size.y, z: size.z };
    return root;
}
