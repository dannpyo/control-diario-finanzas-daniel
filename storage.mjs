const db = new Promise((resolve, reject) => {
    const request = indexedDB.open('control-finanzas-v2', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('state');
    request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
    };
    request.onerror = () => reject(request.error);
});

export async function read(key) {
    const database = await db;
    return new Promise((resolve, reject) => {
        const request = database.transaction('state').objectStore('state').get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

export async function snapshot(key) {
    const database = await db;
    return new Promise((resolve, reject) => {
        const transaction = database.transaction('state');
        const store = transaction.objectStore('state');
        const value = store.get(key);
        const revision = store.get(`revision:${key}`);
        transaction.oncomplete = () => resolve({value: value.result, revision: revision.result ?? 0});
        transaction.onabort = () => reject(transaction.error);
    });
}

// The revision check and all related writes share the same IndexedDB transaction.
export async function save(value, key, expectedRevision, {backup = false, clearBackup = false, guard} = {}) {
    const database = await db;
    return new Promise((resolve, reject) => {
        const transaction = database.transaction('state', 'readwrite');
        const store = transaction.objectStore('state');
        const revisionKey = `revision:${key}`;
        const revision = store.get(revisionKey);
        let conflict = false;
        if (guard) {
            const related = store.get(`revision:${guard.key}`);
            related.onsuccess=()=>{
                if ((related.result??0)!==guard.revision) {
                    conflict=true;
                    transaction.abort();
                    return;
                }
                if ('value' in guard) {
                    store.put(guard.value,guard.key);
                    store.put(guard.revision+1,`revision:${guard.key}`);
                }
            };
        }
        revision.onsuccess = () => {
            if ((revision.result ?? 0) !== expectedRevision) {
                conflict = true;
                transaction.abort();
                return;
            }
            if (backup) {
                const current = store.get(key);
                current.onsuccess = () => store.put(current.result ?? null, 'previous');
            }
            if (clearBackup) store.delete('previous');
            store.put(value, key);
            store.put(expectedRevision + 1, revisionKey);
        };
        transaction.oncomplete = () => resolve(expectedRevision + 1);
        transaction.onabort = () => reject(conflict
            ? Error('Otra pestaña guardó cambios. Recargá esta página y repetí la operación.')
            : transaction.error);
    });
}
