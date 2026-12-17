export function createWorldChunkManager({
    THREE,
    scene,
    camera,
    playerPosition,
    chunkSize = 256,
    renderDistance = 900,
    updateInterval = 150
}) {
    const chunks = new Map();
    const originalChildren = scene.children.slice();
    const worldPosition = new THREE.Vector3();
    const playerPoint = new THREE.Vector3();
    const nearestPoint = new THREE.Vector3();
    const projectionView = new THREE.Matrix4();
    const frustum = new THREE.Frustum();
    let lastUpdate = 0;

    function getChunkKey(x, z) {
        const cx = Math.floor(x / chunkSize);
        const cz = Math.floor(z / chunkSize);
        return `${cx},${cz}`;
    }

    function getOrCreateChunk(x, z) {
        const cx = Math.floor(x / chunkSize);
        const cz = Math.floor(z / chunkSize);
        const key = `${cx},${cz}`;
        let chunk = chunks.get(key);
        if (!chunk) {
            chunk = new THREE.Group();
            chunk.name = `WorldChunk_${cx}_${cz}`;
            chunk.position.set(0, 0, 0);
            chunk.userData.chunkX = cx;
            chunk.userData.chunkZ = cz;
            chunk.userData.isWorldChunk = true;
            chunk.frustumCulled = false;
            scene.add(chunk);
            chunks.set(key, chunk);
        }
        return chunk;
    }

    for (const object of originalChildren) {
        if (!object || object.isLight || object.isCamera || object.userData.keepAlwaysVisible) continue;
        const isStaticObject = object.isMesh || object.userData.staticChunk === true;
        if (!isStaticObject) continue;

        object.updateWorldMatrix(true, true);
        object.getWorldPosition(worldPosition);
        const chunk = getOrCreateChunk(worldPosition.x, worldPosition.z);
        scene.remove(object);
        chunk.add(object);
    }

    for (const chunk of chunks.values()) {
        chunk.updateWorldMatrix(true, true);
        const bounds = new THREE.Box3().setFromObject(chunk);
        if (bounds.isEmpty()) {
            const cx = chunk.userData.chunkX * chunkSize;
            const cz = chunk.userData.chunkZ * chunkSize;
            bounds.set(
                new THREE.Vector3(cx, -100, cz),
                new THREE.Vector3(cx + chunkSize, 200, cz + chunkSize)
            );
        }
        chunk.userData.worldBounds = bounds;
        chunk.visible = true;
    }

    function update(now = performance.now()) {
        if (now - lastUpdate < updateInterval) return;
        lastUpdate = now;

        camera.updateMatrixWorld(true);
        projectionView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        frustum.setFromProjectionMatrix(projectionView);
        playerPoint.set(playerPosition.x, playerPosition.y || 0, playerPosition.z);

        for (const chunk of chunks.values()) {
            const bounds = chunk.userData.worldBounds;
            bounds.clampPoint(playerPoint, nearestPoint);
            const withinDistance = playerPoint.distanceToSquared(nearestPoint) <= renderDistance * renderDistance;
            const inView = frustum.intersectsBox(bounds);
            chunk.visible = withinDistance && inView;
        }
    }

    return {
        update,
        getChunkCount() {
            return chunks.size;
        },
        getActiveChunkCount() {
            let count = 0;
            for (const chunk of chunks.values()) if (chunk.visible) count++;
            return count;
        }
    };
}
