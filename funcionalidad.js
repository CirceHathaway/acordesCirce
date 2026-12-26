/* --- VARIABLES GLOBALES DE FIREBASE (Inicializadas en null) --- */
let app, db, storage;
let ref, set, onValue, off, get, push, onChildAdded, remove, onDisconnect; 
let firebaseLoaded = false; 

/* --- CONFIGURACIÓN DE FIREBASE --- */
const firebaseConfig = {
    apiKey: "AIzaSyCbvS4syteiVz4g7fWdDF-jvm1kv8QFtaU",
    authDomain: "acordify-live.firebaseapp.com",
    databaseURL: "https://acordify-live-default-rtdb.firebaseio.com",
    projectId: "acordify-live",
    storageBucket: "acordify-live.firebasestorage.app",
    messagingSenderId: "553273090812",
    appId: "1:553273090812:web:cc45175e08f90d6eb72d79"
};

/* --- CONFIGURACIÓN MUSICAL --- */
const scale = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const flatMap = { "Db": "C#", "Eb": "D#", "Gb": "F#", "Ab": "G#", "Bb": "A#" };
const scaleSpanish = ["DO", "DO#", "RE", "RE#", "MI", "FA", "FA#", "SOL", "SOL#", "LA", "LA#", "SI"];
const scaleDegreesMajor = ["I", "bII", "II", "bIII", "III", "IV", "bV", "V", "bVI", "VI", "bVII", "VII"];
const scaleDegreesMinor = ["I", "bII", "II", "III", "#III", "IV", "bV", "V", "VI", "#VI", "VII", "#VII"];
const filterKeys = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/* --- ESTADO GLOBAL (CON PERSISTENCIA) --- */
let activeFilters = { type: null, key: null, search: '', singer: null };
let displaySongs = []; 
let currentSongIndex = -1; 
let currentSemitones = 0; 
let notationMode = 'en'; // 'en' | 'es' | 'degrees'
let currentSectionNoteId = null;

// NUEVO: Carga el respaldo de la nube de forma instantánea al abrir la app
const backupCustom = localStorage.getItem('acordify_custom_backup');
window.customSongsFirebase = backupCustom ? JSON.parse(backupCustom) : {};

// LEER MEMORIA LOCAL
let savedSize = localStorage.getItem('acordify_fontSize');
let currentFontSize = savedSize ? parseInt(savedSize) : 17;
let showChords = localStorage.getItem('acordify_showChords') !== 'false'; 

let myPlaylist = JSON.parse(localStorage.getItem('myPlaylist')) || [];
let currentContextList = []; 
let lastCloudPlaylistString = ""; 

/* --- VARIABLES LIVE & CHAT --- */
const FIXED_ROOM_ID = "SESSION_1"; 
const VALID_KEYS = ['SOL', 'SAM', 'PASTOR', 'SAMU', 'ANGEL', 'CRIS'];

let currentUserKey = sessionStorage.getItem('acordify_user_key'); 
let isConnected = !!currentUserKey; 

let isChatOpen = false;
let unreadMessages = 0;
let myConnectionRef = null; 

/* --- DECLARACIONES EN WINDOW PARA PREVENIR ERRORES DE MODULO --- */
window.showNotification = function(message) {
    const toast = document.getElementById("toastNotification");
    if (!toast) return; 
    toast.innerText = message;
    toast.className = "custom-notification show"; 
    setTimeout(() => { toast.className = toast.className.replace("show", ""); }, 3000);
}

window.openKeyModal = function() { 
    const modal = document.getElementById('keyModal');
    if(modal) modal.style.display = 'flex'; 
}

window.closeKeyModal = function() { 
    const modal = document.getElementById('keyModal');
    if(modal) modal.style.display = 'none'; 
}

window.generateKeyButtons = function() {
    const grid = document.getElementById('keyGrid');
    if (!grid) return; 
    grid.innerHTML = '';
    filterKeys.forEach(key => {
        let btn = document.createElement('button');
        btn.className = 'key-btn';
        btn.innerText = key;
        btn.onclick = function() { window.openSubKeyModal(key); };
        grid.appendChild(btn);
    });
}

window.openSubKeyModal = function(baseKey) {
    window.closeKeyModal(); 
    let subModal = document.getElementById('subKeyModal');
    if (!subModal) {
        subModal = document.createElement('div'); 
        subModal.id = 'subKeyModal'; 
        subModal.className = 'modal';
        subModal.innerHTML = `<div class="modal-content" style="max-width: 300px;"><h3 style="color: var(--text-primary); margin-top: 0;">¿Mayor o Menor?</h3><div style="display: flex; gap: 15px; justify-content: center; margin-top: 20px;"><button id="btnMajorKey" class="key-btn" style="flex: 1; padding: 20px; font-size: 1.5rem;"></button><button id="btnMinorKey" class="key-btn" style="flex: 1; padding: 20px; font-size: 1.5rem;"></button></div><button class="btn-text" style="margin-top: 20px;" onclick="window.closeSubKeyModal(); window.openKeyModal();">← Volver</button></div>`;
        document.body.appendChild(subModal);
    }
    const btnMajor = document.getElementById('btnMajorKey'); 
    btnMajor.innerText = baseKey; 
    btnMajor.onclick = function() { window.filterByKey(baseKey); window.closeSubKeyModal(); };
    
    const btnMinor = document.getElementById('btnMinorKey'); 
    btnMinor.innerText = baseKey + 'm'; 
    btnMinor.onclick = function() { window.filterByKey(baseKey + 'm'); window.closeSubKeyModal(); };
    subModal.style.display = 'flex';
}

window.closeSubKeyModal = function() { 
    const subModal = document.getElementById('subKeyModal'); 
    if (subModal) subModal.style.display = 'none'; 
}

window.filterByKey = function(selectedKey) { 
    activeFilters.key = selectedKey; 
    window.closeKeyModal(); 
    window.applyGlobalFilters(); 
}

/* --- NORMALIZACIÓN DE TEXTO PARA BÚSQUEDA --- */
function normalizeText(text) {
    if (!text) return '';
    return String(text)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') // Quita tildes, diéresis y convierte ñ -> n
        .toLowerCase()
        .replace(/\s+/g, ' ') // Evita errores por dobles espacios
        .trim();
}

window.applyGlobalFilters = function() { 
    // Mezcla canciones .json con la nube
    let allMergedSongs = [...songs];
    if (window.customSongsFirebase) {
        Object.keys(window.customSongsFirebase).forEach(key => {
            allMergedSongs.push({ ...window.customSongsFirebase[key], fbId: key, isCustom: true });
        });
    }

    const query = normalizeText(activeFilters.search);

    let filtered = allMergedSongs.filter(song => { 
        if (activeFilters.type && song.type !== activeFilters.type) return false; 
        if (activeFilters.key && song.key !== activeFilters.key) return false; 
        
        // --- NUEVA LÓGICA DE CANTANTE ---
        if (activeFilters.singer) {
            // 1. Si la canción NO tiene cantante asignado, la ocultamos de la lista
            if (!song.singer) {
                return false;
            } 
            // 2. Si es un String ("Sol"), la ocultamos si el nombre no es exactamente igual
            else if (typeof song.singer === 'string') {
                if (song.singer !== activeFilters.singer) return false;
            } 
            // 3. Si es un Objeto {"Sol": "G"}, la ocultamos si ese cantante no está en la lista
            else if (typeof song.singer === 'object') {
                if (!song.singer.hasOwnProperty(activeFilters.singer)) return false;
            }
        }

        if (query) { 
            const normalizedTitle = normalizeText(song.title);
            const normalizedArtist = normalizeText(song.artist);
            if (!normalizedTitle.includes(query) && !normalizedArtist.includes(query)) return false; 
        } 
        return true; 
    }); 

    // Si hay búsqueda, prioriza las canciones que EMPIEZAN con lo escrito
    if (query) {
        filtered.sort((a, b) => {
            const aStarts = normalizeText(a.title).startsWith(query) ? 0 : 1;
            const bStarts = normalizeText(b.title).startsWith(query) ? 0 : 1;
            if (aStarts !== bStarts) return aStarts - bStarts;
            return a.title.localeCompare(b.title);
        });
    } else {
        filtered.sort((a, b) => a.title.localeCompare(b.title));
    }

    displaySongs = filtered; 
    renderTable(displaySongs); 
    updateFilterVisuals();  
}

window.filterByType = function(type) { 
    activeFilters.type = activeFilters.type === type ? null : type; 
    window.applyGlobalFilters(); 
}

window.toggleClearSearchBtn = function(value) {
    const btn = document.getElementById('btnClearSearch');
    if (btn) btn.classList.toggle('visible', value.length > 0);
}

window.filterSongs = function() { 
    const input = document.getElementById('searchInput');
    const query = input ? input.value : '';
    activeFilters.search = query; 
    window.toggleClearSearchBtn(query);
    window.applyGlobalFilters(); 
}

window.clearSearch = function(event) {
    if (event) event.stopPropagation();
    const input = document.getElementById('searchInput');
    if (!input) return;
    input.value = '';
    activeFilters.search = '';
    window.toggleClearSearchBtn('');
    window.applyGlobalFilters();
    input.focus();
}

window.exitMobileSearch = function() {
    const input = document.getElementById('searchInput');
    if (input) {
        input.value = '';
        input.blur();
    }
    activeFilters.search = '';
    window.toggleClearSearchBtn('');
    document.body.classList.remove('mobile-search-active');
    window.applyGlobalFilters();
}

window.sortSongs = function(criteria) { 
    let sorted = [...displaySongs]; 
    if (criteria === 'artist') { 
        sorted.sort((a, b) => a.artist.localeCompare(b.artist)); 
        document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active')); 
        if(window.event && window.event.target) window.event.target.classList.add('active'); 
    } 
    renderTable(sorted); 
}

window.resetFilters = function() { 
    activeFilters = { type: null, key: null, search: '', singer: null }; 
    const input = document.getElementById('searchInput');
    if (input) input.value = '';
    window.toggleClearSearchBtn('');
    window.applyGlobalFilters(); 
}

window.filterByArtist = function(artistName) { 
    const searchInput = document.getElementById('searchInput'); 
    if (searchInput) {
        searchInput.value = artistName;
        activeFilters.search = artistName;
        window.toggleClearSearchBtn(artistName);
        window.applyGlobalFilters();
    } 
    if(window.event) window.event.stopPropagation(); 
}

window.openLiveModal = function() { 
    if (!firebaseLoaded) { window.showNotification("Necesitas internet para esto 📡"); return; } 
    const modal = document.getElementById('liveModal'); 
    if(modal) modal.style.display = 'flex'; 
    if (isConnected) showConnectedScreen(); else window.resetLiveModal(); 
}

window.closeLiveModal = function() { 
    const modal = document.getElementById('liveModal'); 
    if(modal) modal.style.display = 'none'; 
}

window.resetLiveModal = function() { 
    document.getElementById('liveConnectionScreen').style.display = 'block'; 
    document.getElementById('liveConnected').style.display = 'none'; 
    document.getElementById('sessionCodeInput').value = ''; 
}

window.askClearPlaylist = function() { 
    const modal = document.getElementById('confirmModal'); 
    if(modal) modal.style.display = 'flex'; 
}

window.closeConfirmModal = function() { 
    const modal = document.getElementById('confirmModal'); 
    if(modal) modal.style.display = 'none'; 
}

window.executeClearList = function() { 
    myPlaylist = []; 
    localStorage.setItem('myPlaylist', JSON.stringify(myPlaylist)); 
    window.closeConfirmModal(); 
    window.showNotification("Lista vaciada correctamente"); 
    if (window.location.pathname.includes('lista.html')) window.loadPlaylistMode(); 
    broadcastChange(); 
}

window.sharePlaylistUrl = function() { 
    if (myPlaylist.length === 0) { window.showNotification("Lista vacía."); return; } 
    
    // Convertimos la lista entera a un texto JSON, luego a Base64, y aseguramos los caracteres para URL
    const encodedList = encodeURIComponent(btoa(JSON.stringify(myPlaylist)));
    
    // Usamos el nuevo parámetro '?list=' en lugar del viejo '?ids='
    const shareUrl = window.location.origin + window.location.pathname + '?list=' + encodedList; 
    
    if (navigator.share) navigator.share({ title: 'Mi Lista', url: shareUrl }); 
    else { navigator.clipboard.writeText(shareUrl); window.showNotification("Link copiado!"); } 
}

window.toggleModal = function(modalId) {
    const modal = document.getElementById(modalId);
    const overlay = document.getElementById('modalOverlay');
    if (modal && modal.classList.contains('active')) {
        window.closeAllModals();
    } else if(modal) {
        window.closeAllModals();
        modal.classList.add('active');
        modal.style.display = 'flex';
        if(overlay) overlay.style.display = 'block';
    }
}

window.openCommentModal = function() { const modal = document.getElementById('commentModal'); if (modal) modal.style.display = 'flex'; }
window.closeCommentModal = function() { const modal = document.getElementById('commentModal'); if (modal) modal.style.display = 'none'; }


/* --- FUNCIÓN DE CARGA DINÁMICA DE FIREBASE --- */
async function initFirebase() {
    try {
        const appModule = await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js");
        const dbModule = await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js");
        ref = dbModule.ref; set = dbModule.set; onValue = dbModule.onValue; off = dbModule.off; get = dbModule.get; push = dbModule.push; onChildAdded = dbModule.onChildAdded; remove = dbModule.remove; onDisconnect = dbModule.onDisconnect;
        app = appModule.initializeApp(firebaseConfig); db = dbModule.getDatabase(app);
        firebaseLoaded = true;
        if (isConnected) reconnectSession();
        
        // --- CONEXIÓN EXITOSA: Leer de Firebase y guardar respaldo ---
        onValue(ref(db, 'custom_songs'), (snapshot) => {
            window.customSongsFirebase = snapshot.val() || {};
            
            // Guardamos el respaldo en el celular para cuando no haya internet
            localStorage.setItem('acordify_custom_backup', JSON.stringify(window.customSongsFirebase));
            
            if(window.location.pathname.includes('lista.html')) {
                window.loadPlaylistMode(); 
            } else {
                window.applyGlobalFilters();
            }
        });

    } catch (error) {
        console.warn("Modo Offline: No se pudo cargar Firebase. Usando respaldo local.", error);
        firebaseLoaded = false;
        
        // --- MODO OFFLINE: Recuperar el respaldo guardado ---
        const backup = localStorage.getItem('acordify_custom_backup');
        window.customSongsFirebase = backup ? JSON.parse(backup) : {};
        
        // Renderizar la interfaz con las canciones del respaldo
        if(window.location.pathname.includes('lista.html')) {
            window.loadPlaylistMode();
        } else {
            window.applyGlobalFilters();
        }
    }
}

/* --- INICIALIZACIÓN --- */
window.onload = function() {
    if (window.location.hash === '#song') history.replaceState(null, null, ' ');
    if (typeof songs !== 'undefined') {
        if (window.location.pathname.includes('lista.html')) {
            window.loadPlaylistMode(); window.generateKeyButtons(); setupDelegatedDragEvents(); 
        } else {
            window.applyGlobalFilters(); window.generateKeyButtons();
        }
        const sessionInput = document.getElementById('sessionCodeInput'); const liveModal = document.getElementById('liveModal'); const chatInput = document.getElementById('chatInput'); const stickerInput = document.getElementById('stickerInput');
        if (sessionInput && liveModal) {
            sessionInput.addEventListener('focus', () => liveModal.classList.add('keyboard-active'));
            sessionInput.addEventListener('blur', () => setTimeout(() => liveModal.classList.remove('keyboard-active'), 200));
            sessionInput.addEventListener('keypress', (e) => { if (e.key === 'Enter') { e.preventDefault(); window.connectToSession(); sessionInput.blur(); } });
        }
        if (chatInput) chatInput.addEventListener('keypress', (e) => { if (e.key === 'Enter') window.sendMessage(); });
        if (stickerInput) stickerInput.addEventListener('change', handleStickerSelection);

        const searchInput = document.getElementById('searchInput');
        if (searchInput) {
            searchInput.addEventListener('focus', () => {
                if (window.innerWidth <= 768) {
                    document.body.classList.add('mobile-search-active');
                    window.scrollTo(0, 0);
                }
            });

            searchInput.addEventListener('blur', () => {
                // Espera 200ms para que el toque en una canción o en "+" no se desplace antes de registrarse
                setTimeout(() => {
                    if (document.activeElement !== searchInput) {
                        document.body.classList.remove('mobile-search-active');
                    }
                }, 200);
            });

            searchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    searchInput.blur(); // Cierra el teclado pero deja los resultados filtrados en pantalla
                }
            });
        }
    }
    setTimeout(initFirebase, 10); 
};

window.addEventListener('online', () => { if (!firebaseLoaded) initFirebase(); });
window.addEventListener('popstate', (event) => { if (isChatOpen) { window.toggleChat(); return; } if (window.location.hash !== '#song') closeSongUI(); });

/* --- LÓGICA MUSICAL --- */
window.openSong = function(indexInGlobalArray) {
    const searchInput = document.getElementById('searchInput');
    if (searchInput) searchInput.blur();
    document.body.classList.remove('mobile-search-active');

    if (window.location.hash === '#song') history.replaceState({ view: 'song' }, null, '#song');
    else history.pushState({ view: 'song' }, null, '#song');

    currentSongIndex = indexInGlobalArray;
    let song = typeof indexInGlobalArray === 'string' ? window.customSongsFirebase[indexInGlobalArray] : songs[indexInGlobalArray];
    if(!song) return;

    currentSemitones = 0; // Se resetea siempre por defecto
    window.currentSongContext = song;
    
    // --- LÓGICA DE MÚLTIPLES CANTANTES ---
    if (song.singer && typeof song.singer === 'object') {
        const modal = document.getElementById('chooseSingerModal');
        const container = document.getElementById('chooseSingerButtons');
        if (modal && container) {
            container.innerHTML = '';
            // Crear un botón por cada cantante que esté en el objeto
            Object.keys(song.singer).forEach(singerName => {
                const targetKey = song.singer[singerName];
                const btn = document.createElement('button');
                btn.className = 'key-btn';
                btn.innerText = `${singerName} (${targetKey})`;
                btn.onclick = function() {
                    // Calculamos la distancia de semitonos entre la nota base de la canción y la nota del cantante
                    currentSemitones = calculateSemitonesDifference(song.key, targetKey);
                    modal.style.display = 'none';
                    renderSongViewUI(song, indexInGlobalArray);
                };
                container.appendChild(btn);
            });
            modal.style.display = 'flex';
            return; // Detenemos la carga de la vista hasta que elija
        }
    }
    
    // Si la canta una sola persona (string), o si no hay cantante, o si ya eligió, carga normal
    renderSongViewUI(song, indexInGlobalArray);
}

function renderSongViewUI(song, indexInGlobalArray) {
    document.getElementById('songListView').style.display = 'none';
    document.getElementById('songDetailView').style.display = 'block';
    
    const mainHeader = document.querySelector('header');
    if (mainHeader) mainHeader.style.display = 'none';
    
    const stickyHeader = document.getElementById('songHeaderSticky');
    if(stickyHeader) stickyHeader.classList.remove('scrolled');
    window.closeHamburgerDropdown();

    document.getElementById('detailTitle').innerText = song.title;
    
    const btnEdit = document.getElementById('btnEditSong');
    if(btnEdit) {
        if(typeof indexInGlobalArray === 'string') {
            btnEdit.style.display = 'flex';
            btnEdit.onclick = function() { window.location.href = `crear.html?edit=${indexInGlobalArray}`; };
        } else {
            btnEdit.style.display = 'none';
        }
    }

    const fullCommentEl = document.getElementById('fullCommentText');
    const btnNotaMain = document.getElementById('btnNotaMain');
    const btnNotaBurger = document.getElementById('hamburgerCommentBtn');
    if (song.comentario) {
        if (fullCommentEl) fullCommentEl.innerText = song.comentario;
        if (btnNotaMain) { btnNotaMain.style.display = 'flex'; btnNotaMain.classList.add('active-note-blink'); }
        if (btnNotaBurger) { btnNotaBurger.style.display = 'flex'; btnNotaBurger.classList.add('active-note-blink'); }
    } else {
        if (btnNotaMain) { btnNotaMain.style.display = 'none'; btnNotaMain.classList.remove('active-note-blink'); }
        if (btnNotaBurger) { btnNotaBurger.style.display = 'none'; btnNotaBurger.classList.remove('active-note-blink'); }
    }
    
    updateSongView();
    updateChordIcon();
    updateNotationButton();
    window.scrollTo(0,0);
}

// NUEVA FUNCIÓN: Calculadora matemática de semitonos 
function calculateSemitonesDifference(baseKey, targetKey) {
    // Normalizamos las notas (por si vienen con m, convertimos a bemoles si existen en flatMap)
    let cleanBase = baseKey.replace('m', '');
    let cleanTarget = targetKey.replace('m', '');
    
    if (flatMap[cleanBase]) cleanBase = flatMap[cleanBase];
    if (flatMap[cleanTarget]) cleanTarget = flatMap[cleanTarget];

    let baseIndex = scale.indexOf(cleanBase);
    let targetIndex = scale.indexOf(cleanTarget);

    if (baseIndex === -1 || targetIndex === -1) return 0; // Si hay un error, no transpone

    // Diferencia natural hacia arriba
    let diff = targetIndex - baseIndex;
    if (diff < 0) diff += 12; 
    
    return diff;
}

window.goHome = function() { if (window.location.hash === '#song') history.back(); else closeSongUI(); }

function closeSongUI() {
    document.getElementById('songDetailView').style.display = 'none';
    const listView = document.getElementById('songListView');
    if(listView) listView.style.display = 'block';
    const mainHeader = document.querySelector('header');
    if (mainHeader) mainHeader.style.display = '';
    window.closeAllModals();
    window.closeHamburgerDropdown();
    window.scrollTo(0,0);
}

function updateSongView() {
    if (currentSongIndex === -1) return;
    const song = window.currentSongContext;
    
    // TRUCO: Une [Coro] [x2] convirtiéndolo en [Coro|x2] antes de procesarlo
    let songOriginal = song.content.replace(/\]\s*\[(x\s*\d+)\]/gi, '|$1]');
    
    let savedSectionNotes = JSON.parse(localStorage.getItem('acordify_section_notes')) || {};
    let currentSongNotes = savedSectionNotes[song.title] || {};
    
    // EXPRESIÓN REGULAR CORREGIDA: Solo detecta secciones al inicio de una línea
    const sections = songOriginal.split(/^\s*\[(.*?)\]/gm);
    let htmlOutput = "";

    // Nuevo contenedor para los botones dinámicos
    const navContainer = document.getElementById('sectionsNav');
    if(navContainer) navContainer.innerHTML = '';

    if (sections[0] && sections[0].trim() !== "") {
        htmlOutput += `<div class="song-card"><div class="song-lyrics">${sections[0]}</div></div>`;
    }

    for (let i = 1; i < sections.length; i += 2) {
        // Separamos la etiqueta principal del multiplicador (si existe)
        let rawTag = sections[i].trim();
        let tagParts = rawTag.split('|');
        let tag = tagParts[0].trim();
        let multiplier = tagParts.length > 1 ? tagParts[1].trim() : null;
        
        let content = sections[i+1] ? sections[i+1] : "";
        let secId = "", secClass = "", abrv = "", label = tag;
        const lowerTag = tag.toLowerCase();

        // Mapeo de estilos y abreviaturas
        if (lowerTag === 'intro') { secId = 'intro'; secClass = 'bg-intro'; abrv = 'IN'; }
        else if (lowerTag === 'verso' || lowerTag === 'verso 1') { secId = 'v1'; secClass = 'bg-v1'; abrv = 'V1'; }
        else if (lowerTag === 'verso 2') { secId = 'v2'; secClass = 'bg-v2'; abrv = 'V2'; }
        else if (lowerTag === 'verso 3') { secId = 'v3'; secClass = 'bg-v3'; abrv = 'V3'; }
        else if (lowerTag === 'verso 4') { secId = 'v4'; secClass = 'bg-v4'; abrv = 'V4'; }
        else if (lowerTag === 'verso 5') { secId = 'v5'; secClass = 'bg-v5'; abrv = 'V5'; }
        else if (lowerTag === 'verso 6') { secId = 'v6'; secClass = 'bg-v6'; abrv = 'V6'; }
        else if (lowerTag === 'puente') { secId = 'p'; secClass = 'bg-p'; abrv = 'P'; }
        else if (lowerTag === 'puente 2') { secId = 'p2'; secClass = 'bg-p2'; abrv = 'P2'; }
        else if (lowerTag === 'coro') { secId = 'c'; secClass = 'bg-c'; abrv = 'C'; }
        else if (lowerTag === 'coro 2') { secId = 'c2'; secClass = 'bg-c2'; abrv = 'C2'; }
        else if (lowerTag === 'coro 3') { secId = 'c3'; secClass = 'bg-c3'; abrv = 'C3'; }
        else if (lowerTag === 'coro 4') { secId = 'c4'; secClass = 'bg-c4'; abrv = 'C4'; }
        else if (lowerTag === 'instrumental') { secId = 'ins'; secClass = 'bg-ins'; abrv = 'INS'; }
        else if (lowerTag === 'final') { secId = 'final'; secClass = 'bg-final'; abrv = 'F'; }
        else { 
            // Manejo de secciones creadas dinámicamente que no coincidan con las estándar
            secId = 'sec-' + Date.now() + i; 
            secClass = 'bg-v1'; 
            abrv = tag.substring(0,2).toUpperCase(); 
        } 
        
        content = content.replace(/^\s+|\s+$/g, '');
        
        let hasNote = !!currentSongNotes[secId];
        let noteIcon = hasNote 
            ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>` 
            : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>`; 
        
        let noteBtnClass = hasNote ? "section-note-btn has-note" : "section-note-btn";

        // HTML del multiplicador (se renderiza solo si existe)
        let multiplierHtml = multiplier ? `<div class="song-badge bg-multiplier"><span class="badge-label">${multiplier}</span></div>` : '';

        // Creamos la tarjeta
        htmlOutput += `
        <div id="sec-${secId}" class="song-card">
            <div class="song-card-header">
                <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                    <div class="song-badge ${secClass}">
                        <span class="badge-circle">${abrv}</span>
                        <span class="badge-label">${label}</span>
                    </div>
                    ${multiplierHtml}
                </div>
                <button class="${noteBtnClass}" onclick="window.openSectionNoteModal('${secId}', '${label}')" title="Anotaciones de ${label}">
                    ${noteIcon}
                </button>
            </div>
            <div class="song-lyrics">${content}</div>
        </div>`;

        // GENERAMOS EL BOTÓN DE NAVEGACIÓN DINÁMICO Y EN ORDEN
        if(navContainer) {
            // Extraer solo la clase del color (removiendo 'bg-')
            let colorClass = secClass.replace('bg-', '') + '-btn';
            
            // Caso especial para las secciones dinámicas (misc)
            if (secId.startsWith('sec-')) colorClass = 'v1-btn'; 
            
            navContainer.innerHTML += `<button class="section-btn ${colorClass}" style="display:flex;" onclick="window.scrollToSection('${secId}')" title="${label}">${abrv}</button>`;
        }
    }

    // --- TRANSPOSICIÓN, MÚLTIPLES CANTANTES E INDICADOR DE TONO ---
    // En modo grados sigue mostrando la nota real en inglés
    document.querySelectorAll('.song-key-display').forEach(el => {
        const trimmedKey = (song.key || '').trim();
        const rootMatch = trimmedKey.match(/^[A-G][#b]?/);
        const cleanRoot = rootMatch ? rootMatch[0] : trimmedKey;
        const isMinor = /^[A-G][#b]?m(?!aj)/.test(trimmedKey);
        const keyMode = notationMode === 'degrees' ? 'en' : notationMode;
        const displayedNote = transformNote(cleanRoot, false, keyMode);
        el.innerText = isMinor ? displayedNote + 'm' : displayedNote;
    });

    let tempDiv = document.createElement('div');
    tempDiv.innerHTML = htmlOutput;
    
    const chords = tempDiv.querySelectorAll('.chord');
    chords.forEach(element => {
        let parts = element.innerText.split('/');
        let newChord = transformNote(parts[0].trim(), false);
        if (parts.length > 1) {
            let newBass = transformNote(parts[1].trim(), true);
            element.innerText = newChord + "/" + newBass;
        } else {
            element.innerText = newChord;
        }
        element.style.display = !showChords ? 'none' : ''; 
    });

    const contentDiv = document.getElementById('songContent');
    contentDiv.innerHTML = tempDiv.innerHTML;
    contentDiv.style.fontSize = currentFontSize + 'px';
}

window.scrollToSection = function(secId) {
    const el = document.getElementById('sec-' + secId);
    if (el) {
        const offset = 100; 
        const elementPosition = el.getBoundingClientRect().top;
        const offsetPosition = elementPosition + window.pageYOffset - offset;
        window.scrollTo({ top: offsetPosition, behavior: 'smooth' });
    }
}

window.toggleChords = function() { showChords = !showChords; localStorage.setItem('acordify_showChords', showChords); updateSongView(); updateChordIcon(); }

function updateChordIcon() {
    const svgs = document.querySelectorAll('.chord-icon-svg');
    svgs.forEach(svg => {
        if (showChords) {
            svg.innerHTML = `<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>`;
            svg.parentElement.style.color = "var(--text-primary)"; 
        } else {
            svg.innerHTML = `<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line>`;
            svg.parentElement.style.color = "#e55039"; 
        }
    });
}

function transformNote(noteStr, isBass = false, overrideMode = null) {
    const mode = overrideMode || notationMode;
    const mod12 = (n) => ((n % 12) + 12) % 12;

    let rootMatch = noteStr.match(/^[A-G][#b]?/);
    if (!rootMatch) return noteStr;

    let root = rootMatch[0];
    let suffix = noteStr.substring(root.length);
    if (flatMap[root]) root = flatMap[root];

    let index = scale.indexOf(root);
    if (index === -1) return noteStr;

    let newIndex = mod12(index + currentSemitones);

    if (mode === 'degrees' && window.currentSongContext && window.currentSongContext.key) {
        const songKey = window.currentSongContext.key.trim();
        const keyRootMatch = songKey.match(/^[A-G][#b]?/);

        if (keyRootMatch) {
            let keyRoot = keyRootMatch[0];
            if (flatMap[keyRoot]) keyRoot = flatMap[keyRoot];
            const origKeyIndex = scale.indexOf(keyRoot);

            if (origKeyIndex !== -1) {
                const isMinorKey = /^[A-G][#b]?m(?!aj)/.test(songKey);
                const transposedKeyIndex = mod12(origKeyIndex + currentSemitones);
                const degreeIndex = mod12(newIndex - transposedKeyIndex);
                const degreesScale = isMinorKey ? scaleDegreesMinor : scaleDegreesMajor;
                let degree = degreesScale[degreeIndex];

                // Menor o disminuido en minúscula (solo en la nota principal, no en el bajo)
                if (!isBass) {
                    if (/^(min|m)(?!aj)/.test(suffix)) {
                        degree = degree.toLowerCase();
                        suffix = suffix.replace(/^(min|m)/, '');
                    } else if (/^(dim|°)/.test(suffix)) {
                        degree = degree.toLowerCase();
                    }
                }
                return degree + suffix;
            }
        }
    }

    let finalNote = mode === 'es' ? scaleSpanish[newIndex] : scale[newIndex];
    return finalNote + suffix;
}

window.applyTranspose = function(amount) { currentSemitones += amount; updateSongView(); }
window.resetTranspose = function() { currentSemitones = 0; updateSongView(); window.closeAllModals(); }

window.toggleNotation = function() {
    const modes = ['en', 'es', 'degrees'];
    const labels = {
        en: 'Notación: Inglés (C, D, E)',
        es: 'Notación: Español (DO, RE, MI)',
        degrees: 'Notación: Grados (I, IV, V)'
    };

    const nextIndex = (modes.indexOf(notationMode) + 1) % modes.length;
    notationMode = modes[nextIndex];

    updateSongView();
    updateNotationButton();
    window.showNotification(labels[notationMode]);
}

function updateNotationButton() {
    const titles = {
        en: 'Notación: Inglés (C, D, E)',
        es: 'Notación: Español (DO, RE, MI)',
        degrees: 'Notación: Grados (I, IV, V)'
    };

    document.querySelectorAll('button[onclick="window.toggleNotation()"]').forEach(btn => {
        btn.title = titles[notationMode];
        btn.classList.remove('notation-es', 'notation-degrees');
        if (notationMode === 'es') btn.classList.add('notation-es');
        else if (notationMode === 'degrees') btn.classList.add('notation-degrees');
    });
}

window.changeFontSize = function(amount) { currentFontSize += amount; if (currentFontSize < 8) currentFontSize = 8; if (currentFontSize > 30) currentFontSize = 30; localStorage.setItem('acordify_fontSize', currentFontSize); updateSongView(); }
window.resetFontSize = function() { currentFontSize = 17; localStorage.setItem('acordify_fontSize', currentFontSize); updateSongView(); window.closeAllModals(); }

window.closeAllModals = function() {
    document.querySelectorAll('.mini-modal').forEach(m => { m.classList.remove('active'); m.style.display = 'none'; });
    const overlay = document.getElementById('modalOverlay'); if(overlay) overlay.style.display = 'none';
}

window.addEventListener('scroll', () => {
    const header = document.getElementById('songHeaderSticky');
    if (header && document.getElementById('songDetailView').style.display === 'block') {
        if (window.scrollY > 10) { header.classList.add('scrolled'); } 
        else { header.classList.remove('scrolled'); window.closeHamburgerDropdown(); }
    }
}, { passive: true });

window.toggleHamburgerDropdown = function(event) { event.stopPropagation(); const dropdown = document.getElementById('hamburgerDropdownMenu'); if (dropdown) { dropdown.classList.toggle('active'); } }
window.closeHamburgerDropdown = function() { const dropdown = document.getElementById('hamburgerDropdownMenu'); if (dropdown) { dropdown.classList.remove('active'); } }

/* --- MANEJO DE ESTADOS DE NOTAS POR SECCIÓN (LECTURA Y EDICIÓN) --- */
window.openSectionNoteModal = function(secId, secLabel) {
    currentSectionNoteId = secId;
    const songTitle = window.currentSongContext.title; // CORRECCIÓN: Usa la canción actual sin importar el origen
    let savedSectionNotes = JSON.parse(localStorage.getItem('acordify_section_notes')) || {};
    let currentSongNotes = savedSectionNotes[songTitle] || {};
    
    document.getElementById('sectionNoteLabel').innerText = `(${secLabel})`;
    const textarea = document.getElementById('sectionNoteTextarea');
    
    if (currentSongNotes[secId]) {
        textarea.value = currentSongNotes[secId];
        textarea.setAttribute('readonly', true);
        document.getElementById('sectionNoteHeaderActions').style.display = 'flex';
        document.getElementById('sectionNoteEditActions').style.display = 'none';
    } else {
        textarea.value = '';
        textarea.removeAttribute('readonly');
        document.getElementById('sectionNoteHeaderActions').style.display = 'none';
        document.getElementById('sectionNoteEditActions').style.display = 'flex';
    }
    
    document.getElementById('sectionNoteModal').style.display = 'flex';
}

window.activateSectionNoteEdit = function() {
    const textarea = document.getElementById('sectionNoteTextarea');
    textarea.removeAttribute('readonly');
    textarea.focus();
    
    document.getElementById('sectionNoteHeaderActions').style.display = 'none';
    document.getElementById('sectionNoteEditActions').style.display = 'flex';
}

window.cancelSectionNoteEdit = function() {
    const songTitle = window.currentSongContext.title; // CORRECCIÓN
    let savedSectionNotes = JSON.parse(localStorage.getItem('acordify_section_notes')) || {};
    let currentSongNotes = savedSectionNotes[songTitle] || {};
    
    if (currentSongNotes[currentSectionNoteId]) {
        document.getElementById('sectionNoteTextarea').value = currentSongNotes[currentSectionNoteId];
        document.getElementById('sectionNoteTextarea').setAttribute('readonly', true);
        document.getElementById('sectionNoteHeaderActions').style.display = 'flex';
        document.getElementById('sectionNoteEditActions').style.display = 'none';
    } else {
        window.closeSectionNoteModal();
    }
}

window.closeSectionNoteModal = function() {
    document.getElementById('sectionNoteModal').style.display = 'none';
    currentSectionNoteId = null;
}

window.saveSectionNote = function() {
    if (!currentSectionNoteId) return;
    const text = document.getElementById('sectionNoteTextarea').value.trim();
    const songTitle = window.currentSongContext.title; // CORRECCIÓN
    
    let savedSectionNotes = JSON.parse(localStorage.getItem('acordify_section_notes')) || {};
    if (!savedSectionNotes[songTitle]) savedSectionNotes[songTitle] = {};
    
    if (text === '') {
        delete savedSectionNotes[songTitle][currentSectionNoteId];
    } else {
        savedSectionNotes[songTitle][currentSectionNoteId] = text;
    }
    
    localStorage.setItem('acordify_section_notes', JSON.stringify(savedSectionNotes));
    window.closeSectionNoteModal();
    updateSongView(); 
    window.showNotification("Anotación guardada 📝");
}

window.deleteSectionNote = function() {
    if (!currentSectionNoteId) return;
    const songTitle = window.currentSongContext.title; // CORRECCIÓN
    
    let savedSectionNotes = JSON.parse(localStorage.getItem('acordify_section_notes')) || {};
    if (savedSectionNotes[songTitle]) {
        delete savedSectionNotes[songTitle][currentSectionNoteId];
        localStorage.setItem('acordify_section_notes', JSON.stringify(savedSectionNotes));
    }
    
    window.closeSectionNoteModal();
    updateSongView();
    window.showNotification("Anotación eliminada 🗑️");
}

function updateFilterVisuals() { 
    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.classList.remove('active');
        if (btn.innerText === activeFilters.type) btn.classList.add('active');
        
        if ((btn.innerText === "Nota" || btn.innerText.startsWith("Nota: ")) && activeFilters.key) {
            btn.classList.add('active');
            btn.innerText = "Nota: " + activeFilters.key;
        } else if (btn.innerText.startsWith("Nota: ") && !activeFilters.key) {
            btn.innerText = "Nota";
        }

        // --- NUEVO: Indicador visual para Cantante ---
        if ((btn.innerText === "Cantante" || btn.innerText.startsWith("Canta: ")) && activeFilters.singer) {
            btn.classList.add('active');
            btn.innerText = "Canta: " + activeFilters.singer;
        } else if (btn.innerText.startsWith("Canta: ") && !activeFilters.singer) {
            btn.innerText = "Cantante";
        }
    }); 
}

function renderTable(data) { 
    const tbody = document.getElementById('tableBody'); 
    if (!tbody) return; 
    if (data.length === 0) {
        const hasExtraFilters = activeFilters.type || activeFilters.key || activeFilters.singer;
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:20px; color:#aaa;">No hay resultados.${hasExtraFilters ? `<br><button onclick="window.resetFilters()" style="margin-top:10px; background:#e55039; color:#fff; border:none; padding:6px 14px; border-radius:20px; font-weight:bold; cursor:pointer;">Quitar filtros activos</button>` : ''}</td></tr>`;
        return;
    }
    let htmlContent = ''; 
    data.forEach((song, index) => { 
        // Si es de Firebase usa su ID (texto), sino su index original en el arreglo local
        const originalIndex = song.isCustom ? song.fbId : songs.indexOf(song); 
        const isAdded = myPlaylist.includes(originalIndex); 
        const btnClass = isAdded ? "btn-add added" : "btn-add"; 
        const btnText = isAdded ? "✓" : "+"; 
        // Formateo comillas por si el ID es texto (FB) o int (Local)
        const paramFormat = typeof originalIndex === 'string' ? `'${originalIndex}'` : originalIndex;
        const btnAction = isAdded ? "" : `onclick="window.addToPlaylist(${paramFormat}, this)"`; 
        
        htmlContent += `<tr><td class="index-col">${index + 1}</td><td class="song-title" onclick="window.openSong(${paramFormat})">${song.title}${song.isCustom ? ' ☁️' : ''}</td><td><span style="background:#333; color: #ffda93; padding:2px 8px; border-radius:4px; font-weight:bold;">${song.key}</span></td><td><span class="artist-link" onclick="window.filterByArtist('${song.artist}')">${song.artist}</span></td><td class="action-col"><button id="addBtn-${originalIndex}" class="${btnClass}" ${btnAction}>${btnText}</button></td></tr>`; 
    }); 
    tbody.innerHTML = htmlContent; 
}

/* --- GESTIÓN DE NOTAS EN LISTA --- */
window.openAddNoteModal = function() {
    document.getElementById('playlistNoteInput').value = '';
    document.getElementById('addNoteModal').style.display = 'flex';
}

window.closeAddNoteModal = function() {
    document.getElementById('addNoteModal').style.display = 'none';
}

window.savePlaylistNote = function() {
    const text = document.getElementById('playlistNoteInput').value.trim();
    if (!text) return;
    // Codificamos el texto para evitar que las comas rompan los Arrays de Firebase o URLs
    const noteId = 'NOTE_' + encodeURIComponent(text);
    myPlaylist.push(noteId);
    localStorage.setItem('myPlaylist', JSON.stringify(myPlaylist));
    window.closeAddNoteModal();
    if (window.location.pathname.includes('lista.html')) window.loadPlaylistMode();
    window.showNotification("Anotación añadida 📝");
    broadcastChange();
}

/* --- GESTIÓN DE CANTANTE EN LISTA --- */
window.openSingerModal = function() {
    if (activeFilters.singer) {
        // Si ya hay un cantante filtrado, al apretar el botón se quita el filtro (Toggle)
        activeFilters.singer = null;
        window.applyGlobalFilters();
    } else {
        document.getElementById('singerFilterModal').style.display = 'flex';
    }
}

window.closeSingerFilterModal = function() {
    document.getElementById('singerFilterModal').style.display = 'none';
}

window.filterBySinger = function(singerName) {
    activeFilters.singer = singerName;
    window.closeSingerFilterModal();
    window.applyGlobalFilters();
}

/* --- CIERRE GLOBAL DE MODALES (Actualizar onclick) --- */
window.onclick = function(event) {
    let keyModal = document.getElementById('keyModal'); 
    let subKeyModal = document.getElementById('subKeyModal'); 
    let confirmModal = document.getElementById('confirmModal'); 
    let commentModal = document.getElementById('commentModal'); 
    let sectionNoteModal = document.getElementById('sectionNoteModal');
    let liveModal = document.getElementById('liveModal');
    let addNoteModal = document.getElementById('addNoteModal');
    let singerFilterModal = document.getElementById('singerFilterModal');
    let chooseSingerModal = document.getElementById('chooseSingerModal');

    if (keyModal && event.target === keyModal) window.closeKeyModal();
    if (subKeyModal && event.target === subKeyModal) window.closeSubKeyModal();
    if (confirmModal && event.target === confirmModal) window.closeConfirmModal();
    if (commentModal && event.target === commentModal) window.closeCommentModal();
    if (sectionNoteModal && event.target === sectionNoteModal) window.closeSectionNoteModal();
    if (liveModal && event.target === liveModal) window.closeLiveModal();
    if (addNoteModal && event.target === addNoteModal) window.closeAddNoteModal();
    if (singerFilterModal && event.target === singerFilterModal) window.closeSingerFilterModal();
    if (chooseSingerModal && event.target === chooseSingerModal) {
        chooseSingerModal.style.display = 'none'; 
    }
    
    window.closeHamburgerDropdown(); 
}

/* --- GESTIÓN DE PLAYLIST --- */
window.addToPlaylist = function(index, btnElement) { if (!myPlaylist.includes(index)) { myPlaylist.push(index); localStorage.setItem('myPlaylist', JSON.stringify(myPlaylist)); if(btnElement) { btnElement.innerText = "✓"; btnElement.classList.add('added'); btnElement.onclick = null; } window.showNotification("Canción agregada a tu lista"); broadcastChange(); } }
window.removeFromPlaylist = function(index, rowElement) { 
    myPlaylist = myPlaylist.filter(id => id !== index); 
    localStorage.setItem('myPlaylist', JSON.stringify(myPlaylist)); 
    if (rowElement && rowElement.parentNode) { 
        rowElement.parentNode.removeChild(rowElement); 
        // Actualizar números ignorando las filas de notas
        let songCounter = 1;
        document.querySelectorAll('#tableBody tr').forEach((row) => { 
            const indexCell = row.querySelector('.index-col'); 
            if(indexCell && !row.classList.contains('playlist-note-row')) {
                indexCell.innerText = songCounter++;
            }
        }); 
        if(myPlaylist.length === 0) { 
            const t = document.getElementById('tableBody');
            if(t) t.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:20px;">Lista vacía.</td></tr>'; 
        } 
    } else { 
        window.loadPlaylistMode(); 
    } 
    broadcastChange(); 
}

window.loadPlaylistMode = function() { 
    const urlParams = new URLSearchParams(window.location.search); 
    const sharedList = urlParams.get('list'); // Nuevo formato blindado
    const legacyIds = urlParams.get('ids');   // Viejo formato por si abren un link anterior
    
    let playlistIds;
    
    if (sharedList) {
        try {
            // Desencriptamos el Base64 y lo volvemos a convertir en el Array original
            playlistIds = JSON.parse(atob(sharedList)); 
        } catch(e) {
            console.error("Error al leer lista compartida", e);
            playlistIds = myPlaylist;
        }
    } else if (legacyIds) {
        // Soporte para los links viejos (separados por coma)
        playlistIds = legacyIds.split(',').map(id => {
            if (typeof id === 'string' && id.startsWith('NOTE_')) return id;
            return isNaN(id) ? id : Number(id);
        });
    } else {
        playlistIds = myPlaylist;
    }
    
    currentContextList = playlistIds; 
    
    // Si entró por link, actualiza el botón para guardar la lista
    if (sharedList || legacyIds) { 
        const shareBtn = document.getElementById('shareListBtn'); 
        if(shareBtn) { 
            shareBtn.innerText = "Guardar esta lista compartida"; 
            shareBtn.onclick = function() { 
                myPlaylist = playlistIds; 
                localStorage.setItem('myPlaylist', JSON.stringify(myPlaylist)); 
                window.showNotification("¡Lista guardada!"); 
                setTimeout(() => window.location.href = 'lista.html', 2000); 
            }; 
        } 
    } 
    
    // Decodifica las notas o busca la canción donde corresponda
    displaySongs = playlistIds.map(id => {
        if (typeof id === 'string' && id.startsWith('NOTE_')) {
            return { isNote: true, text: decodeURIComponent(id.replace('NOTE_', '')) };
        }
        if (typeof id === 'string' && window.customSongsFirebase && window.customSongsFirebase[id]) {
            return { ...window.customSongsFirebase[id], fbId: id, isCustom: true };
        }
        return songs[id];
    }).filter(s => s !== undefined); 
    
    renderPlaylistTable(displaySongs, playlistIds); 
}

function renderPlaylistTable(songsData, originalIds) { 
    const tbody = document.getElementById('tableBody'); 
    if(!tbody) return; 
    if (songsData.length === 0) { tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:20px;">Lista vacía.</td></tr>'; return; } 
    
    let htmlContent = ''; 
    let songCounter = 1;

    songsData.forEach((item, i) => { 
        const globalIndex = originalIds[i]; 
        const paramFormat = typeof globalIndex === 'string' ? `'${globalIndex.replace(/'/g, "\\'")}'` : globalIndex;
        
        if (item.isNote) {
            htmlContent += `<tr data-index="${globalIndex}" class="draggable-row playlist-note-row" oncontextmenu="window.event.preventDefault(); window.event.stopPropagation(); return false;">
                <td class="index-col" style="color:var(--accent); text-align:center;">•</td>
                <td colspan="3" class="note-text-cell" style="color:var(--accent); font-weight:bold; font-style:italic;">${item.text}</td>
                <td class="action-col"><button class="btn-remove" onclick="window.removeFromPlaylist(${paramFormat}, this.closest('tr'))">×</button></td>
            </tr>`; 
        } else {
            const song = item;
            // IMPORTANTE: Al hacer clic en la canción, mandamos a window.openSong el ID global, no la posición "i".
            htmlContent += `<tr data-index="${globalIndex}" class="draggable-row" oncontextmenu="window.event.preventDefault(); window.event.stopPropagation(); return false;">
                <td class="index-col">${songCounter++}</td>
                <td class="song-title" onclick="window.openSong(${paramFormat})">${song.title}${song.isCustom ? ' ☁️' : ''}</td>
                <td><span style="background:#333; color: #ffda93; padding:2px 8px; border-radius:4px; font-weight:bold;">${song.key}</span></td>
                <td style="color: var(--text-white);">${song.artist}</td>
                <td class="action-col"><button class="btn-remove" onclick="window.removeFromPlaylist(${paramFormat}, this.closest('tr'))">×</button></td>
            </tr>`; 
        }
    }); 
    tbody.innerHTML = htmlContent; 
}

function saveNewOrder() { 
    const rows = document.querySelectorAll('#tableBody tr'); 
    const newPlaylist = []; 
    
    rows.forEach(row => { 
        let id = row.getAttribute('data-index'); 
        if (id !== null) {
            // Si el ID es texto (Nota o ID de Firebase) se pushea como string. 
            // Solo si es un número puramente numérico local se convierte a Int.
            if (isNaN(id) || id.startsWith('NOTE_')) {
                newPlaylist.push(id);
            } else {
                newPlaylist.push(parseInt(id)); 
            }
        }
    }); 
    
    myPlaylist = newPlaylist; 
    localStorage.setItem('myPlaylist', JSON.stringify(myPlaylist)); 
    if (typeof currentContextList !== 'undefined') currentContextList = newPlaylist; 
    
    let songCounter = 1;
    rows.forEach((row) => { 
        const indexCell = row.querySelector('.index-col'); 
        if(indexCell && !row.classList.contains('playlist-note-row')) { 
            indexCell.innerText = songCounter++; 
        } 
    }); 
    window.showNotification("Orden guardado"); 
    broadcastChange(); 
}

function changeSongInPlaylist(direction) { 
    if (!currentContextList || currentContextList.length === 0) return; 
    
    // Filtramos un arreglo nuevo (soloCanciones) ignorando los elementos de nota
    const soloCanciones = currentContextList.filter(id => typeof id !== 'string' || !id.startsWith('NOTE_'));
    if (soloCanciones.length === 0) return;

    // Buscamos la canción actual dentro de ese arreglo filtrado
    let currentPos = soloCanciones.indexOf(currentSongIndex); 
    if (currentPos === -1) return; 
    
    let newPos = currentPos + direction;
    
    // Loop infinito (si llega al final pasa al principio y viceversa)
    if (newPos >= soloCanciones.length) newPos = 0; 
    else if (newPos < 0) newPos = soloCanciones.length - 1; 
    
    let nextSongID = soloCanciones[newPos]; 
    window.openSong(nextSongID); 
}

function setupDelegatedDragEvents() {
    const tbody = document.getElementById('tableBody'); 
    if (!tbody) return; 

    let pressTimer, isDragging = false, draggingRow = null, startY = 0;

    const handleStart = (e) => {
        const row = e.target.closest('.draggable-row'); 
        // No arrastrar si el clic es sobre un botón de eliminar
        if (!row || e.target.closest('button')) return; 
        
        isDragging = false; 
        startY = e.type.includes('touch') ? e.touches[0].clientY : e.clientY; 
        
        // En escritorio se reacciona casi instantáneo (150ms), en móvil espera pulsación larga (600ms)
        const delay = e.type.includes('touch') ? 600 : 150; 

        pressTimer = setTimeout(() => { 
            isDragging = true; 
            draggingRow = row; 
            row.classList.add('dragging'); 
            if (navigator.vibrate) navigator.vibrate(50); 
            
            // Bloquea la selección de texto accidental en escritorio al arrastrar
            if (e.type === 'mousedown') document.body.style.userSelect = 'none'; 
        }, delay); 
    };

    const handleMove = (e) => {
        if (!isDragging && draggingRow === null) {
            const currentY = e.type.includes('touch') ? e.touches[0].clientY : e.clientY; 
            if (Math.abs(currentY - startY) > 10) clearTimeout(pressTimer); 
        } else if (isDragging && draggingRow) { 
            e.preventDefault(); 
            const currentY = e.type.includes('touch') ? e.touches[0].clientY : e.clientY; 
            const currentX = e.type.includes('touch') ? e.touches[0].clientX : e.clientX; 
            
            // Oculta temporalmente la fila arrastrada para detectar qué fila HTML está físicamente debajo del cursor
            draggingRow.style.visibility = 'hidden'; 
            const elementBelow = document.elementFromPoint(currentX, currentY); 
            draggingRow.style.visibility = ''; 

            const rowBelow = elementBelow ? elementBelow.closest('tr') : null; 
            if (rowBelow && rowBelow !== draggingRow && rowBelow.parentNode === tbody) { 
                const bounding = rowBelow.getBoundingClientRect(); 
                const offset = bounding.y + (bounding.height / 2); 
                if (currentY - offset > 0) rowBelow.after(draggingRow); 
                else rowBelow.before(draggingRow); 
            } 
        }
    };

    const handleEnd = (e) => { 
        clearTimeout(pressTimer); 
        document.body.style.userSelect = ''; 
        if (isDragging && draggingRow) { 
            isDragging = false; 
            draggingRow.classList.remove('dragging'); 
            draggingRow = null; 
            saveNewOrder(); 
            if (e && e.cancelable) e.preventDefault(); 
        } 
    };

    // 1. Eventos Táctiles (Celular / Tablet)
    tbody.addEventListener('touchstart', handleStart, { passive: false });
    tbody.addEventListener('touchmove', handleMove, { passive: false });
    tbody.addEventListener('touchend', handleEnd); 
    tbody.addEventListener('touchcancel', handleEnd);

    // 2. Eventos de Ratón (Modo Escritorio)
    tbody.addEventListener('mousedown', handleStart);
    document.addEventListener('mousemove', handleMove, { passive: false });
    document.addEventListener('mouseup', handleEnd);
}

window.connectToSession = function() { if (!firebaseLoaded) { window.showNotification("Sin conexión para Live"); return; } const codeInput = document.getElementById('sessionCodeInput').value.trim().toUpperCase(); if (!codeInput) { alert("Ingresa la clave."); return; } if (!VALID_KEYS.includes(codeInput)) { alert("Clave incorrecta."); return; } currentUserKey = codeInput; sessionStorage.setItem('acordify_user_key', currentUserKey); isConnected = true; const roomRef = ref(db, 'sessions/' + FIXED_ROOM_ID); const chatRef = ref(db, 'chats/' + FIXED_ROOM_ID); const connectionsRef = ref(db, 'connections/' + FIXED_ROOM_ID); myConnectionRef = push(connectionsRef); set(myConnectionRef, currentUserKey); onDisconnect(myConnectionRef).remove(); get(roomRef).then((snapshot) => { if (snapshot.exists() && snapshot.val()) { window.showNotification("Sincronizando con la banda... 📡"); } else { set(roomRef, myPlaylist).then(() => window.showNotification("Sala iniciada. Lista subida ☁️")); set(chatRef, null); } startListening(roomRef); startChatListener(); updateUIConnected(); window.closeLiveModal(); }).catch((error) => { console.error(error); alert("Error de conexión"); }); }
function reconnectSession() { if (!firebaseLoaded || !currentUserKey) return; const roomRef = ref(db, 'sessions/' + FIXED_ROOM_ID); const connectionsRef = ref(db, 'connections/' + FIXED_ROOM_ID); myConnectionRef = push(connectionsRef); set(myConnectionRef, currentUserKey); onDisconnect(myConnectionRef).remove(); startListening(roomRef); startChatListener(); updateUIConnected(); broadcastChange(); }
function startListening(roomRef) { onValue(roomRef, (snapshot) => { const cloudPlaylist = snapshot.val() || []; const cloudString = JSON.stringify(cloudPlaylist); if (cloudString !== JSON.stringify(myPlaylist) && cloudString !== lastCloudPlaylistString) { myPlaylist = cloudPlaylist; localStorage.setItem('myPlaylist', JSON.stringify(myPlaylist)); lastCloudPlaylistString = cloudString; if (window.location.pathname.includes('lista.html')) { window.loadPlaylistMode(); } else if (!window.location.hash) { document.querySelectorAll('.btn-add').forEach(btn => { const rowId = parseInt(btn.id.split('-')[1]); if (myPlaylist.includes(rowId)) { btn.innerText = "✓"; btn.classList.add('added'); btn.onclick = null; } else { btn.innerText = "+"; btn.classList.remove('added'); btn.setAttribute('onclick', `window.addToPlaylist(${rowId}, this)`); } }); } } }); }
function updateUIConnected() { const btnLive = document.getElementById('btnLiveHeader'); const btnChat = document.getElementById('btnChatHeader'); if(btnLive) { btnLive.classList.add('active'); btnLive.innerText = "📡 " + currentUserKey; } if(btnChat) btnChat.style.display = 'flex'; }
window.disconnectSession = function() { if (!isConnected) return; if (!firebaseLoaded) { isConnected = false; updateUIDisconnected(); return; } const roomRef = ref(db, 'sessions/' + FIXED_ROOM_ID); const chatRef = ref(db, 'chats/' + FIXED_ROOM_ID); const connectionsRef = ref(db, 'connections/' + FIXED_ROOM_ID); get(connectionsRef).then((snapshot) => { if (snapshot.size <= 1) { set(chatRef, null); } if(myConnectionRef) remove(myConnectionRef); off(roomRef); off(chatRef); isConnected = false; currentUserKey = null; sessionStorage.removeItem('acordify_user_key'); lastCloudPlaylistString = ""; updateUIDisconnected(); window.resetLiveModal(); window.showNotification("Desconectado 🔌"); window.closeLiveModal(); }); }
function updateUIDisconnected() { const btnLive = document.getElementById('btnLiveHeader'); const btnChat = document.getElementById('btnChatHeader'); if(btnLive) { btnLive.classList.remove('active'); btnLive.innerText = "📡 LIVE"; } if(btnChat) { btnChat.style.display = 'none'; document.getElementById('chatOverlay').style.display = 'none'; isChatOpen = false; } }
function broadcastChange() { if (!isConnected || !firebaseLoaded) return; const roomRef = ref(db, 'sessions/' + FIXED_ROOM_ID); lastCloudPlaylistString = JSON.stringify(myPlaylist); set(roomRef, myPlaylist).catch((e) => console.error(e)); }
window.toggleChat = function() { if (!firebaseLoaded) { window.showNotification("Necesitas internet para chatear"); return; } const overlay = document.getElementById('chatOverlay'); const badge = document.getElementById('chatBadge'); isChatOpen = !isChatOpen; if(isChatOpen) { overlay.style.display = 'flex'; history.pushState({chat: true}, null, "#chat"); unreadMessages = 0; if(badge) { badge.innerText = '0'; badge.style.display = 'none'; } setTimeout(() => { const chatBox = document.getElementById('chatMessages'); if(chatBox) chatBox.scrollTop = chatBox.scrollHeight; }, 100); } else { overlay.style.display = 'none'; if(window.location.hash === '#chat') history.back(); } }
window.sendMessage = function() { const input = document.getElementById('chatInput'); const msgText = input.value.trim(); if(!msgText || !isConnected || !firebaseLoaded) return; sendToFirebase(msgText, 'TEXT'); input.value = ''; }
function handleStickerSelection(event) { const file = event.target.files[0]; if (!file || !isConnected || !firebaseLoaded) { if(!firebaseLoaded) window.showNotification("Necesitas internet para stickers"); return; } if (file.size > 2 * 1024 * 1024) { alert("La imagen es muy pesada. Usa una más pequeña."); return; } const reader = new FileReader(); reader.onload = function(e) { const base64String = e.target.result; sendToFirebase(base64String, 'STICKER'); }; reader.readAsDataURL(file); event.target.value = ''; }
function sendToFirebase(content, type) { if (!firebaseLoaded) return; const chatRef = ref(db, 'chats/' + FIXED_ROOM_ID); const newMessage = { user: currentUserKey, text: content, type: type, time: new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) }; push(chatRef, newMessage); }
function startChatListener() { const chatRef = ref(db, 'chats/' + FIXED_ROOM_ID); const chatBox = document.getElementById('chatMessages'); const badge = document.getElementById('chatBadge'); if (!chatBox) return; chatBox.innerHTML = ''; onChildAdded(chatRef, (snapshot) => { const msg = snapshot.val(); renderMessage(msg); if(!isChatOpen) { unreadMessages++; if(badge) { badge.innerText = unreadMessages; badge.style.display = 'flex'; } } else { if(chatBox) chatBox.scrollTop = chatBox.scrollHeight; } }); }
function renderMessage(msg) { const chatBox = document.getElementById('chatMessages'); if(!chatBox) return; const isMe = msg.user === currentUserKey; const div = document.createElement('div'); let bubbleClass = 'message-bubble'; if (msg.type === 'STICKER') bubbleClass += ' msg-sticker'; if (isMe) { bubbleClass += ' msg-me'; } else { bubbleClass += ' msg-other'; if (msg.user === 'SOL') bubbleClass += ' user-SOL'; else if (msg.user === 'SAM') bubbleClass += ' user-SAM'; else if (msg.user === 'PASTOR') bubbleClass += ' user-PASTOR'; else if (msg.user === 'SAMU') bubbleClass += ' user-SAMU'; else if (msg.user === 'ANGEL') bubbleClass += ' user-ANGEL'; else if (msg.user === 'CRIS') bubbleClass += ' user-CRIS'; else bubbleClass += ' user-UNKNOWN'; } div.className = bubbleClass; let contentHtml = ''; if (msg.type === 'STICKER') contentHtml = `<img src="${msg.text}" alt="sticker" loading="lazy">`; else contentHtml = msg.text; div.innerHTML = `<span class="msg-sender">${isMe ? 'Tú' : msg.user}</span>${contentHtml}<span class="msg-time">${msg.time}</span>`; chatBox.appendChild(div); }

if ('serviceWorker' in navigator) { window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js')); }
let deferredPrompt; const actionBtn = document.getElementById('actionBtn'); window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; if (actionBtn) { actionBtn.innerHTML = "📲 Instalar"; actionBtn.style.color = "#4cd137"; actionBtn.classList.add('mode-install'); actionBtn.classList.remove('mode-share'); } });
if (actionBtn) { actionBtn.addEventListener('click', async (e) => { e.preventDefault(); if (deferredPrompt) { deferredPrompt.prompt(); const { outcome } = await deferredPrompt.userChoice; deferredPrompt = null; if (outcome === 'accepted') resetToShare(); } else window.shareApp(); }); }
window.addEventListener('appinstalled', () => resetToShare());
function resetToShare() { if (!actionBtn) return; actionBtn.innerHTML = "Compartir"; actionBtn.style.color = "#ffffff"; actionBtn.classList.remove('mode-install'); actionBtn.classList.add('mode-share'); }

let touchStartX = 0; let touchStartY = 0;
document.addEventListener('touchstart', function(e) { if (document.getElementById('songDetailView').style.display === 'block') { touchStartX = e.changedTouches[0].screenX; touchStartY = e.changedTouches[0].screenY; } }, { passive: true }); 
document.addEventListener('touchend', function(e) { if (document.getElementById('songDetailView').style.display === 'block') { let touchEndX = e.changedTouches[0].screenX; let touchEndY = e.changedTouches[0].screenY; handleSwipeGesture(touchStartX, touchEndX, touchStartY, touchEndY); } }, { passive: true });
function handleSwipeGesture(startX, endX, startY, endY) { const diffX = startX - endX; const diffY = startY - endY; const absDiffX = Math.abs(diffX); const absDiffY = Math.abs(diffY); const minSwipeDistance = 60; if (absDiffX > absDiffY && absDiffX > minSwipeDistance) { if (diffX > 0) { changeSongInPlaylist(1); } else { changeSongInPlaylist(-1); } } }
