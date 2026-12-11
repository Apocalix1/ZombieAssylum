export {party };
import { magazzino, party as stateParty } from "../state.js";
import{puoIniziareAzione} from "./cibo_e_acqua-ui.js";
import "../logic/studio.js";
import { Personaggio, syncPartyFromServer, salvaPersonaggioCloud, fetchUserCharacters, apiUrl, buildAuthHeaders, refreshPartyListeners, fermaSincronizzazioneCompleta } from "../logic/logic.js";
import { processAutomaticActions} from "./cibo_e_acqua-ui.js";
import "../ui/magazzino-ui.js";
import { getPendingDeadIds,queueCommand, processPendingCommands, syncStatiDalServer, syncDocumentiDalServer } from "../logic/logic.js";
import { registraEventoCampoCorrente } from "../logic/campo.js";
const party = stateParty;

// Esposizioni Globali per compatibilità con HTML inline e altri script non-modulari
window.showLobbyScreen = showLobbyScreen;
window.apriScheda = apriScheda;
window.chiudiScheda = chiudiScheda;
window.renderCharacterList = renderCharacterList;
window.chiudiModal = chiudiModal;
window.assistenzaSelezionata = null;
window.mostraNotificaInAlto = mostraNotificaInAlto;

const STATI_PREDEFINITI = {
    'Impaurito':   [{stat:'Intelligenza', valore:-2}, {stat:'Forza', valore:1}],
    'Indebolito':  [{stat:'Forza', valore:-2}, {stat:'Costituzione',valore:-1}],
    'Rallentato':  [{stat:'Destrezza', valore:-2}],
    'Confuso':     [{stat:'Intelligenza', valore:-1}, {stat:'Saggezza', valore:-2}],
    'Rinvigorito': [{stat:'Forza', valore:1}, {stat:'Costituzione', valore:1}],
    'Ispirato':    [{stat:'Carisma', valore:2}],
}

window.onclick = function(event) {
    if (event.target.className === 'modal') {
        if (event.target.id === 'modal-creazione') return; // si chiude solo con ANNULLA
        event.target.style.display = "none";
    }
}

function findPerkData(nomePerk, preferisciRobot = false) {
    const targetName = getPerkBaseName(nomePerk);
    const perkDb = window.DATABASE_PERK || globalThis.DATABASE_PERK || {};
    const cats = Object.keys(perkDb);
    if (preferisciRobot && perkDb.robotici) cats.unshift('robotici');
    for (const cat of cats) {
        const lista = Array.isArray(perkDb[cat]) ? perkDb[cat] : [];
        const found = lista.find(p => perkNamesMatch(getPerkBaseName(p.nome), targetName));
        if (found) return found;
    }
    return null;
}


function chiudiModal(id) {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
}

function chiudiScheda() {
    chiudiModal('modal-scheda');
}

function apriScheda(idx) {
    const p = party[idx];
    if (!p) return;

    const nomeEl = document.getElementById('scheda-nome');
    const statsEl = document.getElementById('scheda-stats');
    const bioEl = document.getElementById('scheda-bio');
    const modalEl = document.getElementById('modal-scheda');
    if (!nomeEl || !statsEl || !bioEl || !modalEl) return;

    const isRobot = !!p.isRobot;
    const staminaMax = Number(p.staminaMax ?? 10);
    const stamina = Number(p.staminaAttuale ?? 0);
    const lingua = Array.isArray(p.lingueConosciute) && p.lingueConosciute.length
        ? p.lingueConosciute.join(', ')
        : 'Nessuna';
    const perks = Array.isArray(p.perks) && p.perks.length
        ? p.perks.map(perk => (typeof perk === 'string' ? perk : perk?.nome || 'Perk sconosciuto')).join(', ')
        : 'Nessuno';

    nomeEl.textContent = p.nome || 'Sopravvissuto';
    statsEl.innerHTML = `
        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap:8px; text-align:left;">
            <div><strong>Forza:</strong> ${p.forza ?? 0}</div>
            <div><strong>Destrezza:</strong> ${p.destrezza ?? 0}</div>
            <div><strong>Costituzione:</strong> ${p.costituzione ?? 0}</div>
            <div><strong>Intelligenza:</strong> ${p.intelligenza ?? 0}</div>
            <div><strong>Saggezza:</strong> ${p.saggezza ?? 0}</div>
            <div><strong>Carisma:</strong> ${p.carisma ?? 0}</div>
            <div><strong>Stamina:</strong> ${stamina.toFixed(1)} / ${staminaMax}</div>
            <div><strong>CA:</strong> ${p.CA ?? 0}</div>
            ${isRobot
                ? `<div><strong>PF Robotici:</strong> ${p.robotPF ?? 0} / ${p.robotPFMax ?? 0}</div>
                   <div><strong>Batteria:</strong> ${Number(p.batteryHours ?? 0).toFixed(1)}h / ${Number(p.batteryHoursMax ?? 0).toFixed(0)}h</div>`
                : `<div><strong>PF Reali:</strong> ${p.puntiFeritaReali ?? 0} / ${p.puntiFeritaRealiMax ?? 0}</div>
                   <div><strong>Fame:</strong> ${Number(p.fame ?? 0).toFixed(1)} / 14</div>
                   <div><strong>Sete:</strong> ${Number(p.sete ?? 0).toFixed(1)} / 4</div>
                   <div><strong>Sonno:</strong> ${Number(p.sonno ?? 0).toFixed(1)} / 8</div>`}
        </div>
    `;

    bioEl.innerHTML = `
        <div style="text-align:left; margin-top:10px;">
            <p><strong>Proprietario:</strong> ${p.ownerUsername || 'N/D'}</p>
            <p><strong>Competenze:</strong> ${Array.isArray(p.competenze) && p.competenze.length ? p.competenze.join(', ') : 'Nessuna'}</p>
            <p><strong>Lingue:</strong> ${lingua}</p>
            <p><strong>Perk:</strong> ${perks}</p>
        </div>
    `;

    modalEl.style.display = 'block';
}

function escapeHtml(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeJsString(text) {
    return String(text ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function renderCharacterList() {
    const container = document.getElementById('lobby-characters');
    if (!container) return;

    const user = getCurrentUser();
    if (!user) {
        container.innerHTML = '<div style="color:#aaa; text-align:center;">Accedi per visualizzare i personaggi.</div>';
        return;
    }

    let serverChars = [];
    if (user.token && user.role !== 'ospite') {
        serverChars = await fetchUserCharacters();
    }

    const key = `user_chars_${user.username}`;
    const localNames = JSON.parse(localStorage.getItem(key) || '[]');
    const byName = new Map();

    for (const c of serverChars) {
        const nome = c?.nome || c?.data?.nome;
        if (nome) byName.set(nome, c);
    }
    for (const nome of localNames) {
        if (!byName.has(nome)) {
            byName.set(nome, { nome, id: null, status: 'locale', data: { nome } });
        }
    }

    const chars = Array.from(byName.values())
        .sort((a, b) => String(a?.nome || a?.data?.nome || '').localeCompare(String(b?.nome || b?.data?.nome || ''), 'it'));

    window._lobbyCharsById = {};
    for (const c of chars) {
        if (c?.id != null) window._lobbyCharsById[c.id] = c;
    }

    if (!chars.length) {
        container.innerHTML = '<div style="color:#aaa; text-align:center;">Nessun personaggio disponibile. Creane uno per iniziare.</div>';
        return;
    }

    container.innerHTML = chars.map(ch => {
        const nome = ch?.nome || ch?.data?.nome || 'Sconosciuto';
        const status = (ch?.status || '').toLowerCase();
        const campoBaseIdRaw = ch?.campo_base_id ?? ch?.campoBaseId ?? ch?.data?.campoBaseId;
        const campoBaseId = Number.isFinite(Number(campoBaseIdRaw)) ? Number(campoBaseIdRaw) : null;
        const isDead = status === 'morto';
        const isActive = !isDead && status === 'vivo' && Number.isInteger(campoBaseId);
        const isWaiting = !isDead && !isActive;

        let statoHtml = '<span style="color:#95a5a6;">In attesa</span>';
        if (isDead) statoHtml = '<span style="color:#c0392b;">Morto</span>';
        if (isActive) statoHtml = '<span style="color:#27ae60;">In gioco</span>';

        let azioni = '';
        if (isActive && ch.id != null) {
            azioni += `<button class="btn-hero" onclick="entraInGiocoDaLobby('${escapeJsString(nome)}', ${Number(ch.id)})">🎮 Entra</button>`;
        } else if (isWaiting && ch.id != null && typeof window.riattivaPersonaggioInAttesa === 'function') {
            azioni += `<button class="btn-hero" onclick="riattivaPersonaggioInAttesa('${escapeJsString(nome)}', ${Number(ch.id)})">♻️ Rimanda in gioco</button>`;
        } else if (!isDead) {
            azioni += `<button class="btn-hero" onclick="mandaInGiocoDaLobby('${escapeJsString(nome)}')">🚀 Manda in gioco</button>`;
        }

        azioni += ` <button class="btn-big btn-cancel" onclick="eliminaPersonaggioLobby('${escapeJsString(nome)}', ${ch.id != null ? Number(ch.id) : 'null'}, ${isActive ? 'true' : 'false'})">🗑️ Elimina</button>`;

        return `
            <div style="background:#111; border:1px solid #333; border-radius:8px; padding:12px;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:8px;">
                    <strong>${escapeHtml(nome)}</strong>
                    <span style="font-size:0.85rem;">${statoHtml}</span>
                </div>
                <div style="display:flex; gap:8px; flex-wrap:wrap;">${azioni}</div>
            </div>
        `;
    }).join('');
}

document.getElementById('overlay')?.addEventListener('click', function() {
    chiudiCimitero();
    chiudiSpedizione();
});

export async function showLobbyScreen(user) {
    if (user && user.role === 'master') {
        if (typeof window.showMasterHub === 'function') {
            await window.showMasterHub();
        }
        return;
    }

    window.guestMode = false;
    document.body.classList.remove('guest-mode');
    window.currentRole = 'Lobby';
    const landing = document.getElementById('landing-screen');
    const game = document.getElementById('game-screen');
    const lobby = document.getElementById('lobby-screen');
    if (landing) landing.classList.add('hidden');
    if (game) game.classList.add('hidden');
    if (lobby) lobby.classList.remove('hidden');
    updateRoleIndicator(user && user.role ? (user.role === 'master' ? 'Master' : 'Giocatore') : 'Giocatore');
    const userEl = document.getElementById('lobby-user');
    if (userEl) userEl.textContent = user ? `Utente: ${user.username}` : '';

    const masterBtn = document.getElementById('btn-master-panel');
    if (masterBtn) {
        if (user && user.role === 'master') {
            masterBtn.classList.remove('hidden');
        } else {
            masterBtn.classList.add('hidden');
        }
    }
    await syncPartyFromServer();
    renderCharacterList();
    // Mostra subito le proposte in sospeso per questo utente
    renderProposte();
    // Polling per nuove proposte (opzionale)
    if (!window._propostePolling) {
        window._propostePolling = setInterval(() => {
            renderProposte();
        }, 500);
    }
}

window.tornaAlMasterHub = async function() {
    if (typeof fermaPollingPartyMaster === 'function') {
        fermaPollingPartyMaster();
    }
    if (typeof window.showMasterHub === 'function') {
        await window.showMasterHub();
    }
};

window.mandaInGiocoDaLobby = async function(nome) {
    const user = getCurrentUser();
    if (!user) return alert('Devi essere loggato.');

    // Controllo limite 3 personaggi per giocatore (non master)
    if (user.role !== 'master') {
        const viviUser = party.filter(p => p.user_id === user.id);
        if (viviUser.length >= 3) {
            return alert('Puoi avere massimo 3 personaggi in gioco alla volta.');
        }
    }

    const localDataRaw = localStorage.getItem(`personaggio_${encodeURIComponent(nome)}`);
    if (!localDataRaw) return alert('Dati locali non trovati.');
    try {
        const stats = JSON.parse(localDataRaw);
        const p = Object.assign(new Personaggio(stats.nome, stats.giornoInizio || 0), stats);
        const campoScelto = await window.chiediCampoBase();
        if (!campoScelto) return;
        const campoBaseId = campoScelto.id;

        // Se ha già un ID, proviamo PUT per evitare il limite
         if (p.id) {
             const res = await fetch(apiUrl(`/api/personaggi/${p.id}`), {
                method: 'PUT',
                headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ data: JSON.stringify(p), status: 'vivo', campoBaseId })
            });
            if (res.ok) {
                window.setCampoBaseCorrente({ id: campoBaseId, nome: campoScelto.nome || '' });
                alert(`✅ ${nome} è stato riattivato con successo in "${campoScelto.nome}"!`);
                renderCharacterList();
                return;
            }
        }

        await salvaPersonaggioCloud(p, campoBaseId);
        window.setCampoBaseCorrente({ id: campoBaseId, nome: campoScelto.nome || '' });
        alert(`✅ ${nome} è stato mandato in gioco con successo in "${campoScelto.nome}"!`);
        renderCharacterList();
    } catch (e) {
        alert('Errore: ' + e.message);
    }
};

window.depositaInStazioneMobile = function(idx, chiave, quantita) {
    const p = party[idx];
    if (!p || !hasPerk(p, 'Stazione mobile')) return alert('Non hai il perk Stazione mobile.');
    p.initStazioneMobile();
    if (p.stazioneMobileTotale + quantita > p.stazioneMobileCapacita) {
        return alert(`Capacità della stazione superata (max ${p.stazioneMobileCapacita}).`);
    }
    const disponibile = p.inventario[chiave] || 0;
    if (disponibile < quantita) return alert('Non hai abbastanza risorse nell\'inventario.');
    p.inventario[chiave] -= quantita;
    p.stazioneMobile[chiave] = (p.stazioneMobile[chiave] || 0) + quantita;
    salvaPersonaggioCloud(p);
    aggiornaInterfaccia();
};

window.ritiraDaStazioneMobile = function(idx, chiave, quantita) {
    const p = party[idx];
    if (!p) return;
    p.initStazioneMobile();
    const disponibile = p.stazioneMobile[chiave] || 0;
    if (disponibile < quantita) return alert('Non hai abbastanza risorse nella stazione mobile.');
    p.stazioneMobile[chiave] -= quantita;
    p.inventario[chiave] = (p.inventario[chiave] || 0) + quantita;
    salvaPersonaggioCloud(p);
    aggiornaInterfaccia();
};

window.entraInGiocoDaLobby = async function(nome, id) {
    const user = getCurrentUser();
    if (!user) return alert('Devi essere loggato.');

    // Controllo limite 2 personaggi per giocatore (non master)
    if (user.role !== 'master') {
        const viviUser = party.filter(p => p.user_id === user.id);
        if (viviUser.length >= 2) {
            return alert('Puoi avere massimo 2 personaggi in gioco alla volta.');
        }
    }

    try {
        const response = await fetch(apiUrl(`/api/personaggi/${id}`), { headers: buildAuthHeaders() });
        if (!response.ok) throw new Error('Personaggio non trovato');
        const data = await response.json();
        const pData = data.personaggio;
        if (!pData || pData.status === 'morto') {
            alert('Questo personaggio è morto e non può essere giocato.');
            return;
        }
        let stats = {};
        if (pData.data && typeof pData.data === 'object') stats = pData.data;
        else if (typeof pData.data === 'string') try { stats = JSON.parse(pData.data); } catch(e) {}
          if (pData.campo_base_id) {
            let nomeCampo = '';
            try {
                const campi = await window.fetchCampiBase();
                nomeCampo = campi.find(c => c.id === pData.campo_base_id)?.nome || '';
            } catch (e) { /* fallback silenzioso */ }
            window.setCampoBaseCorrente({ id: pData.campo_base_id, nome: nomeCampo });
        }
        await showGameScreen(window.isGuestUser && window.isGuestUser() ? 'Ospite' : 'Giocatore');
        if (typeof window.ricaricaCampoCorrente === 'function') {
            await window.ricaricaCampoCorrente();
        }
        window.aggiornaDisplayCampoBase && window.aggiornaDisplayCampoBase();
    } catch (e) {
        alert('Errore: ' + e.message);
    }
};

window.eliminaPersonaggioLobby = async function(nome, id, isActive) {
    if (!confirm(`Eliminare definitivamente "${nome}"? Azione irreversibile.`)) return;
    try {
        // Elimina dal server solo se l'ID è valido
        if (id && id !== 'null' && id !== 'undefined' && !isNaN(id)) {
            const res = await fetch(apiUrl(`/api/personaggi/${id}`), {
                method: 'DELETE',
                headers: buildAuthHeaders()
            });
            if (!res.ok) throw new Error('Errore eliminazione');
        }
        // Rimuovi da localStorage
        localStorage.removeItem(`personaggio_${encodeURIComponent(nome)}`);
        const user = getCurrentUser();
        if (user) {
            const key = `user_chars_${user.username}`;
            const arr = JSON.parse(localStorage.getItem(key) || '[]').filter(n => n !== nome);
            localStorage.setItem(key, JSON.stringify(arr));
        }
        // Rimuovi dal party (se presente)
        const idx = party.findIndex(p => p.nome === nome);
        if (idx !== -1) party.splice(idx, 1);
        mostraNotificaInAlto(`${nome} eliminato.`, 'successo');
        renderCharacterList();
        aggiornaInterfaccia();
    } catch (e) {
        alert('Errore: ' + e.message);
    }
};

function annullaCollaborazioniPersonaggio(personaggio) {
    const eraCollaboratore = (a) => a && (a.collaboratoreNome === personaggio.nome || a.teacherName === personaggio.nome);
    party.forEach(p => {
        if (p === personaggio) return;
        if (eraCollaboratore(p.azioneCorrente)) {
            mostraNotificaInAlto(`${p.nome}: azione annullata, il collaboratore ${personaggio.nome} è stato eliminato.`, 'avviso');
            p.azioneCorrente = (p.codaAzioni || []).shift() || null;
        }
        p.codaAzioni = (p.codaAzioni || []).filter(a => !eraCollaboratore(a));
    });

    // Rimborso risorse per l'azione che il personaggio eliminato stava svolgendo
    const az = personaggio.azioneCorrente;
    if (az?.tipo === 'alchimia' && az.costoMateriali) {
        magazzino.materialiAlchemici += az.costoMateriali;
        mostraNotificaInAlto(`Rimborsati ${az.costoMateriali} materiali alchemici (azione interrotta di ${personaggio.nome}).`, 'successo');
        window.updateMagazzinoFields?.({ materialiAlchemici: magazzino.materialiAlchemici });
    } else if ((az?.tipo === 'artificeria' || az?.tipo === 'artificeria-smontaggio') && az.costoIngranaggi) {
    magazzino.ingranaggi = (magazzino.ingranaggi || 0) + az.costoIngranaggi;
    mostraNotificaInAlto(`Rimborsati ${az.costoIngranaggi} ingranaggi (azione interrotta di ${personaggio.nome}).`, 'successo');
    window.updateMagazzinoFields?.({ ingranaggi: magazzino.ingranaggi });
} else if (az?.tipo === 'cucina') {
        // NUOVO: rimborso cucina interrotta
        let cambiati = false;
        if (az.costoCibo) { magazzino.cibo += az.costoCibo; cambiati = true; }
        if (az.costoAcqua) { magazzino.acqua += az.costoAcqua; cambiati = true; }
        if (cambiati) {
            mostraNotificaInAlto(`Rimborsate risorse di cucina (azione interrotta di ${personaggio.nome}).`, 'successo');
            window.updateMagazzinoFields?.({ cibo: magazzino.cibo, acqua: magazzino.acqua });
        }
    } else if (az?.tipo === 'conserva' && az.costoMateriali) {
        // NUOVO: rimborso conserva interrotta
        magazzino.materialiAlchemici += az.costoMateriali;
        mostraNotificaInAlto(`Rimborsati ${az.costoMateriali} materiali alchemici (conserva interrotta di ${personaggio.nome}).`, 'successo');
        window.updateMagazzinoFields?.({ materialiAlchemici: magazzino.materialiAlchemici });
    }
}

export function inizializzaBottoniUI() {

    document.getElementById('lobby-btn-entra')?.addEventListener('click', () => {
        if (typeof window.entraInGioco === 'function') window.entraInGioco();
    });

    document.getElementById("btn-biblioteca")?.addEventListener("click", () => {
        document.getElementById("modal-biblioteca").style.display = "flex";
    });

    document.getElementById("btn-annulla-creazione")?.addEventListener("click", () => {
        document.getElementById("modal-creazione").style.display = "none";
    });
}

// ⚠️ NIENT'ALTRO qui fuori. Nessuna chiamata a inizializzaBottoniUI() o initMobileModeToggle()
// a livello di modulo: devono girare UNA sola volta, dentro initUI(), quando il DOM è pronto.

let _uiInitialized = false;

function initUI() {
    if (_uiInitialized) return;
    _uiInitialized = true;

    if (typeof inizializzaBottoniUI === 'function') {
        inizializzaBottoniUI();
    }
    if (typeof window.initMobileModeToggle === 'function') {
        window.initMobileModeToggle();
    }

    document.getElementById('overlay')?.addEventListener('click', function() {
        if (typeof chiudiCimitero === 'function') chiudiCimitero();
        if (typeof chiudiSpedizione === 'function') chiudiSpedizione();
    });

    document.getElementById('btn-player')?.addEventListener('click', () => {
        if (typeof window.showPlayerAuth === 'function') window.showPlayerAuth();
    });
    document.getElementById('btn-master')?.addEventListener('click', () => {
        if (typeof window.showMasterAuth === 'function') window.showMasterAuth();
    });
    document.getElementById('btn-login')?.addEventListener('click', () => {
        if (typeof window.loginUser === 'function') window.loginUser();
    });
    document.getElementById('btn-register')?.addEventListener('click', () => {
        if (typeof window.registerUser === 'function') window.registerUser();
    });
    document.getElementById('btn-guest')?.addEventListener('click', () => {
        if (typeof window.continueAsGuest === 'function') window.continueAsGuest();
    });

    document.getElementById('lobby-btn-recluta')?.addEventListener('click', () => {
        if (typeof window.avviaCreazione === 'function') {
            window.avviaCreazione();
        } else {
            const modal = document.getElementById('modal-creazione');
            if (modal) modal.style.display = 'block';
        }
    });

    if (typeof window.showLandingScreen === 'function') {
        window.showLandingScreen();
    } else {
        console.warn('showLandingScreen non definita in initUI');
    }

    if (typeof avviaAscoltoDatiCloud === 'function') {
        avviaAscoltoDatiCloud();
    }
    if (typeof refreshPartyListeners === 'function') {
        refreshPartyListeners();
    }

    if (typeof checkBackend === 'function') {
        checkBackend();
        setInterval(checkBackend, 10000);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUI);
} else {
    initUI();
}
window._proposte = window._proposte || [];
if (!window._propostePolling) {
    window._propostePolling = setInterval(() => {
        const u = getCurrentUser();
        if (u && u.token && u.role !== 'ospite') sincronizzaProposteDalServer();
    }, 3000);
}
window.passaTempoGlobale = window.passaTempoGlobale || (typeof passaTempoGlobale === 'function' ? passaTempoGlobale : undefined);

let oreTotali = 0;
window.oreTotali = 0;
let cimitero = [];
window.magazzino = magazzino;

export function mostraNotificaInAlto(msg, tipo = 'info', targetUserId = null) {
    const user = getCurrentUser ? getCurrentUser() : window.currentUser;
    
    // Filtro notifiche: il master vede tutto, il giocatore vede solo le sue (o quelle globali se targetUserId è null)
    if (user && user.role !== 'master') {
        if (targetUserId !== null && user.id !== targetUserId) {
            return; // Notifica non destinata a questo utente
        }
    }

    const el = document.getElementById('toast-notify');
    if (el) {
        el.textContent = msg;
        el.dataset.tipo = tipo;
        el.classList.add('show');
        clearTimeout(mostraNotificaInAlto._timer);
        mostraNotificaInAlto._timer = setTimeout(() => el.classList.remove('show'), 2400);
        return;
    }
    console.log(`[${tipo}] ${msg}`);
}

function mostraCongegniBase() {
    let testo = "=== STRUTTURE FISSE ===\n";
    
    if (magazzino.congegniFissi.length === 0) {
        testo += "Nessun congegno installato nella base.\n";
    } else {
        magazzino.congegniFissi.forEach(c => {
            testo += `• ${c.nome} ${c.dettagli}\n`;
        });
    }

    testo += "\n=== DISPOSITIVI A CONTEGGIO ===\n";
    for (let [nomeItem, quantita] of Object.entries(magazzino.congegniConteggio)) {
        if (quantita > 0) {
            testo += `• ${nomeItem}: x${quantita}\n`;
        }
    }

    alert(testo);
}

import { masterInviaDocumento, masterApplicaStato } from '../logic/master_action.js';


function rimborsaAzione(az, p) {
    const campi = {};
    const aggiungi = (k, q) => { if (q > 0) { magazzino[k] = (magazzino[k] || 0) + q; campi[k] = magazzino[k]; } };

    switch (az.tipo) {
        case 'alchimia':
        case 'conserva':
            aggiungi('materialiAlchemici', az.costoMateriali || 0); break;
        case 'artificeria':
            aggiungi('ingranaggi', az.costoIngranaggi || 0);
            if (az.dettagliExtra && az.dettagliExtra.tipo === 'estrazione_robot') {
                aggiungi('ingranaggi', az.dettagliExtra.qta * 2);
                const src = party.find(q => q.id === az.dettagliExtra.sorgenteId);
                if (src) { src.batteryHours = Math.min(src.batteryHoursMax, (src.batteryHours || 0) + az.dettagliExtra.qta); salvaPersonaggioCloud(src); }
            }
            break;
        case 'cucina':
            aggiungi('cibo', az.costoCibo || 0); aggiungi('acqua', az.costoAcqua || 0); break;
        case 'bevi':
            aggiungi('acqua', az.qty || 0); break;
        case 'nutri': {
            const d = az.dati; if (!d) break;
            const q = d.qty || 1;
            if (d.tipo === 'delizioso') aggiungi(d.potenziato ? 'piattiDeliziosiPotenziati' : (d.daMaestria ? 'piattiDeliziosiMaestria' : 'piattiDeliziosi'), q);
            else if (d.tipo === 'avariato') aggiungi('ciboAvariato', q);
            else aggiungi('cibo', q);
            break;
        }
        case 'cuoco_miserabile': aggiungi('ciboAvariato', 15); break;
        case 'alchimista_disperato': aggiungi('ciboAvariato', 10); break;
        case 'igienizza':
            aggiungi('materialiAlchemici', Math.ceil(((az.pezziBase || 0) + (az.pezziAvanzati || 0)) / 3)); break;
        case 'ricarica_robot':
            if (magazzino.stazioneRicarica) {
                magazzino.stazioneRicarica.batterie += (az.oreTotali || 0) * 5;
                magazzino.stazioneRicarica.robotIdOccupante = null;
                campi.stazioneRicarica = magazzino.stazioneRicarica;
            }
            break;
        case 'trascrivi_pergamena':
            if (az.costoMana) p.manaAttuale = Math.min(p.manaMax, (p.manaAttuale || 0) + az.costoMana);
            if (az.pergamenaVuota) {
                const { luogo, ...perg } = az.pergamenaVuota;
                p.initInventarioBase();
                p.inventario.pergamenePersonali = p.inventario.pergamenePersonali || [];
                p.inventario.pergamenePersonali.push(perg);
            }
            break;
        // igienizza_magica, proiettile esplosivo: la carica / l'esplosivo consumati non tornano
    }
    if (Object.keys(campi).length && typeof window.updateMagazzinoFields === 'function') window.updateMagazzinoFields(campi);
}

function tutteLeAzioni(q) { return [q.azioneCorrente, ...(q.codaAzioni || [])].filter(Boolean); }

// Per un'azione di assistenza, ritrova l'azione del capogruppo
function trovaCapogruppo(assistente, az) {
    for (const q of party) {
        if (q === assistente) continue;
        for (const a of tutteLeAzioni(q)) {
            if (az.tipo === 'alchimia-assistenza' && a.tipo === 'alchimia' && a.collaboratoreNome === assistente.nome && a.nomeRicetta === az.nomeRicetta) return { p: q, az: a };
            if (az.tipo === 'artificeria-assistenza' && (a.tipo === 'artificeria' || a.tipo === 'artificeria-smontaggio') && (a.collaboratoriIds || []).includes(assistente.id) && a.ricettaNome === az.ricettaNome) return { p: q, az: a };
        }
    }
    return null;
}

// Azioni di assistenza legate a un'azione capogruppo
function trovaAssistenti(capo, azCapo) {
    const out = [];
    party.forEach(q => {
        if (q === capo) return;
        tutteLeAzioni(q).forEach(a => {
            if (azCapo.tipo === 'alchimia' && a.tipo === 'alchimia-assistenza' && q.nome === azCapo.collaboratoreNome && a.nomeRicetta === azCapo.nomeRicetta) out.push({ p: q, az: a });
            if ((azCapo.tipo === 'artificeria' || azCapo.tipo === 'artificeria-smontaggio') && a.tipo === 'artificeria-assistenza' && (azCapo.collaboratoriIds || []).includes(q.id) && a.ricettaNome === azCapo.ricettaNome) out.push({ p: q, az: a });
        });
    });
    return out;
}

function rimuoviAzioneDaPg(q, a) {
    if (q.azioneCorrente === a) q.azioneCorrente = (q.codaAzioni || []).shift() || null;
    else q.codaAzioni = (q.codaAzioni || []).filter(x => x !== a);
}

window.annullaAzione = async function(idx, posizione) {
    const p = party[idx];
    const user = getCurrentUser();
    const isMaster = user && user.role === 'master';
    if (!p || !user || !(isMaster || p.user_id === user.id)) return;

    const haCorrente = !!p.azioneCorrente;
    const az = haCorrente ? (posizione === 0 ? p.azioneCorrente : (p.codaAzioni || [])[posizione - 1])
                          : (p.codaAzioni || [])[posizione];
    if (!az) return;
    if (az.tipo === 'esplora') return alert("Un'esplorazione si interrompe con il ritiro, non da qui.");

    // Se è un'assistenza, si annulla tutto il lavoro di gruppo partendo dal capogruppo
    let capo = p, azCapo = az;
    if (az.tipo === 'alchimia-assistenza' || az.tipo === 'artificeria-assistenza') {
        const trovato = trovaCapogruppo(p, az);
        if (trovato) { capo = trovato.p; azCapo = trovato.az; }
    }
    const assistenti = trovaAssistenti(capo, azCapo);
    const coinvolti = [{ p: capo, az: azCapo }, ...assistenti];

    // Un giocatore può toccare solo i propri personaggi
    if (!isMaster && coinvolti.some(c => c.p.user_id !== user.id)) {
        return alert('Questa azione coinvolge personaggi di altri giocatori: chiedi al Master di annullarla.');
    }

    const iniziata = capo.azioneCorrente === azCapo && azCapo.oreRimanenti < azCapo.oreTotali;
    const rimborsa = isMaster || !iniziata;
    const nomi = coinvolti.length > 1 ? ` (coinvolge anche ${coinvolti.slice(1).map(c => c.p.nome).join(', ')})` : '';
    const avviso = rimborsa ? 'Le risorse impegnate verranno restituite.' : 'Era già in corso: le risorse impegnate andranno perse.';
    if (!confirm(`Annullare "${azCapo.tipo.toUpperCase()}" di ${capo.nome}${nomi}?\n${avviso}`)) return;

    if (rimborsa) rimborsaAzione(azCapo, capo);
    coinvolti.forEach(c => rimuoviAzioneDaPg(c.p, c.az));

    for (const c of coinvolti) await salvaPersonaggioCloud(c.p);
    mostraNotificaInAlto(`Azione di ${capo.nome} annullata.`, 'avviso');
    if (document.getElementById('modal-riorganizza')?.style.display === 'block') renderRiorganizzaModal(idx);
    aggiornaInterfaccia();
};

window.apriStatiPersonaggio = function(idx) {
    const p = party[idx];
    if (!p) return;
    
    let modal = document.getElementById('modal-stati-personaggio');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-stati-personaggio';
        modal.className = 'modal';
        modal.innerHTML = `
            <div class="modal-content">
                <h2 style="color:#2980b9; letter-spacing: 2px; margin-bottom:15px;">✨ STATI E BUFF</h2>
                <div id="stati-personaggio-content" style="text-align:left; max-height:400px; overflow-y:auto; background:#111; padding:10px; border:1px solid #333;"></div>
                <div class="modal-footer">
                    <button class="btn-big btn-cancel" onclick="chiudiModal('modal-stati-personaggio')">CHIUDI</button>
                </div>
            </div>`;
        document.body.appendChild(modal);
    }
    
    const content = document.getElementById('stati-personaggio-content');
    const stati = p.statiAlterati || [];
    
    if (stati.length === 0) {
        content.innerHTML = '<p style="color:#aaa;">Nessuno stato alterato attivo.</p>';
    } else {
        content.innerHTML = stati.map((s, i) => `
            <div style="background:#222; padding:10px; border:1px solid ${s.tipo === 'buff' ? '#27ae60' : '#c0392b'}; margin-bottom:8px; border-radius:4px;">
                <div style="font-weight:bold; color:${s.tipo === 'buff' ? '#2ecc71' : '#e74c3c'}; margin-bottom:4px;">${s.nome.toUpperCase()} (${s.tipo})</div>
                <div style="font-size:0.9rem; color:#eee; margin-bottom:4px;">${s.descrizione || s.desc || ''}</div>
                <div style="font-size:0.8rem; color:#aaa;">Durata residua: ${s.durata} min</div>
            </div>
        `).join('');
    }
    
    modal.style.display = 'block';
};

window.masterCambiaProprieta = async function(idx) {
    const user = getCurrentUser();
    if (!user || user.role !== 'master') return;
    
    const p = party[idx];
    if (!p || !p.id) return alert('Personaggio non valido o non ancora salvato sul server (assicurati che sia in gioco).');

    const nuovoUserId = prompt(`Attuale proprietario di ${p.nome}: ${p.ownerUsername || 'Nessuno'} (ID: ${p.user_id})\n\nInserisci il nuovo ID UTENTE (numero) del giocatore a cui vuoi assegnare il personaggio:`);
    if (!nuovoUserId || isNaN(parseInt(nuovoUserId))) return;

    const nuovoUsername = prompt(`Inserisci il nuovo USERNAME del giocatore (opzionale, serve per la visualizzazione nella card):`, "Giocatore");

    if (!confirm(`Vuoi davvero trasferire la proprietà di ${p.nome} all'utente ID ${nuovoUserId} (${nuovoUsername})?`)) return;

    // Aggiorna i dati sul client
    p.user_id = parseInt(nuovoUserId);
    p.ownerUsername = nuovoUsername || "Giocatore";

    try {
        // Invia l'aggiornamento al server includendo i campi di proprietà nel body
        const res = await fetch(apiUrl(`/api/personaggi/${p.id}`), {
            method: 'PUT',
            headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ 
                data: JSON.stringify(p), 
                user_id: p.user_id, 
                owner_username: p.ownerUsername 
            })
        });

        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || 'Errore durante il trasferimento sul server.');
        }
        
        if (typeof window.mostraNotificaInAlto === 'function') {
            window.mostraNotificaInAlto(`👤 ${p.nome} è stato assegnato con successo a ${p.ownerUsername}.`, 'successo');
        }
        
        if (typeof window.salvaPersonaggioCloud === 'function') window.salvaPersonaggioCloud(p);
        aggiornaInterfaccia();
    } catch(e) {
        alert('Errore nel cambio di proprietà: ' + e.message);
    }
};

window.modificatoriCorrenti = [];

window.apriPannelloMaster = async function apriPannelloMaster() {
    const modal = document.getElementById('modal-master-panel');
    const content = document.getElementById('master-panel-content');
    if (!modal || !content) return;
    modal.style.display = 'block';

    const validCharacters = party.filter(p => p.id && !isNaN(p.id));
    const options = validCharacters.length > 0
        ? validCharacters.map(p => `<option value="${p.id}">${p.nome}</option>`).join('')
        : '<option value="">Nessun personaggio valido disponibile</option>';
    const opzioniStatiPredefiniti = Object.keys(STATI_PREDEFINITI)
        .map(nome => `<option value="${nome}">${nome}</option>`).join('');

    content.innerHTML = `
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px;">
            <div style="border-right: 1px solid #333; padding-right: 20px;">
          
                <h3 style="color:#f1c40f;">📜 Invia Documento</h3>
                <div style="margin-bottom: 10px;">
                    <label style="display: block; margin-bottom: 4px; color: #ccc;">Destinatario:</label>
                    <select id="master-doc-target" style="width:100%; background:#222; color:white; border:1px solid #444; padding:6px;">
                        <option value="" disabled selected>Seleziona destinatario...</option>
                        ${options}
                    </select>
                </div>
                <div style="margin-bottom: 10px;">
                    <label style="display: block; margin-bottom: 4px; color: #ccc;">Titolo:</label>
                    <input type="text" id="master-doc-titolo" placeholder="Inserisci titolo" style="width: 100%; background: #222; color: white; border: 1px solid #444; padding: 6px;">
                </div>
                <div style="margin-bottom: 10px;">
                    <label style="display: block; margin-bottom: 4px; color: #ccc;">Lingua:</label>
                    <select id="master-doc-lingua" style="width: 100%; background: #222; color: white; border: 1px solid #444; padding: 6px;">
                        <option value="Verbum">Verbum (Lingua comune)</option>
                        <option value="Yazyk">Yazyk (Lingua di Diefrost)</option>
                        <option value="Engenity">Engenity (Lingua di Engenia)</option>
                        <option value="Chrimil">Chrimil (Lingua di Chrimata)</option>
                        <option value="Ridulphi">Ridulphi (Lingua di Rodulphia)</option>
                        <option value="Antali">Antali (Lingua di Talassio)</option>
                        <option value="Puleun">Puleun (Lingua di Britannia/Greenhill)</option>
                        <option value="Eklesti">Eklesti (Lingua della Terra dei cieli)</option>
                        <option value="Meer">Meer (Lingua del Grande Blu)</option>
                    </select>
                </div>
                <div style="margin-bottom: 10px;">
                    <label style="display: block; margin-bottom: 4px; color: #ccc;">Testo:</label>
                    <textarea id="master-doc-testo" rows="4" placeholder="Contenuto del documento..." style="width: 100%; background: #222; color: white; border: 1px solid #444; padding: 6px;"></textarea>
                </div>
                <button class="btn-hero" onclick="masterActionInvia()" style="width: 100%;">Invia Documento</button>
            </div>
            <button class="btn-hero" style="font-size: 0.8rem; padding: 6px 10px;" onclick="apriStatisticheMaster()">📊 Statistiche</button>
            <div id="modal-statistiche-master" class="modal" style="display:none;">
                <div class="modal-content" style="background:#1a1a1a; color:#fff; width:80%; max-width:800px; padding:20px; border-radius:8px;">
                    <h2 style="color:#f1c40f; letter-spacing: 2px; margin-bottom:15px;">📊 STATISTICHE GLOBALI</h2>
                    <div style="display:flex; gap:10px; margin-bottom:15px; flex-wrap:wrap;">
                        <button class="btn-hero" onclick="mostraStatisticheTab('perk')">Perk</button>
                        <button class="btn-hero" onclick="mostraStatisticheTab('incantesimi')">Incantesimi</button>
                        <button class="btn-hero" onclick="mostraStatisticheTab('ricette')">Ricette</button>
                        <button class="btn-hero" onclick="mostraStatisticheTab('crafting')">Crafting</button>
                        <button class="btn-big btn-cancel" onclick="chiudiStatisticheMaster()" style="margin-left:auto;">Chiudi</button>
                    </div>
                    <div id="statistiche-contenuto" style="max-height:400px; overflow-y:auto; border:1px solid #333; padding:10px; background:#111; text-align:left;">
                        <!-- Contenuto dinamico -->
                    </div>
                </div>
            </div>
            <div>
                <h3 style="color:#f1c40f;">⚙️ Applica Stato</h3>
                <div style="margin-bottom: 10px;">
                    <label style="display: block; margin-bottom: 4px; color: #ccc;">Personaggio target:</label>
                    <select id="master-state-target" style="width: 100%; background: #222; color: white; border: 1px solid #444; padding: 6px;">
                        <option value="">Seleziona...</option>
                        ${options}
                    </select>
                </div>
                <div style="margin-bottom: 10px;">
                    <label style="display: block; margin-bottom: 4px; color: #ccc;">Stato preimpostato:</label>
                    <select id="master-state-preset" style="width: 100%; background: #222; color: white; border: 1px solid #444; padding: 6px;" onchange="applicaPresetStato()">
                        ${opzioniStatiPredefiniti}
                    </select>
                </div>
                <div style="margin-bottom: 10px;">
                    <label style="display: block; margin-bottom: 4px; color: #ccc;">Nome stato:</label>
                    <input type="text" id="master-state-nome" placeholder="Es. Impaurito" value="Impaurito" style="width: 100%; background: #222; color: white; border: 1px solid #444; padding: 6px;">
                </div>
                <div style="margin-bottom: 10px;">
                    <label style="display: block; margin-bottom: 4px; color: #ccc;">Tipo:</label>
                    <select id="master-state-tipo" style="width: 100%; background: #222; color: white; border: 1px solid #444; padding: 6px;">
                        <option value="debuff">Debuff</option>
                        <option value="buff">Buff</option>
                        <option value="stato">Stato</option>
                    </select>
                </div>
                <div style="margin-bottom: 10px;">
                    <label style="display: block; margin-bottom: 4px; color: #ccc;">Durata (minuti):</label>
                    <input type="number" id="master-state-durata" placeholder="0 = permanente" value="60" style="width: 100%; background: #222; color: white; border: 1px solid #444; padding: 6px;">
                </div>
                <div style="margin-bottom: 10px;">
                    <label style="display: block; margin-bottom: 4px; color: #ccc;">Descrizione:</label>
                    <input type="text" id="master-state-desc" placeholder="Effetto dello stato..." style="width: 100%; background: #222; color: white; border: 1px solid #444; padding: 6px;">
                </div>
                <div style="margin-bottom: 10px;">
                    <label style="display: block; margin-bottom: 6px; color: #ccc;">Modificatori alle statistiche:</label>
                    <div id="master-modificatori-list" style="display:grid; gap:6px; margin-bottom:8px;"></div>
                    <button class="btn-hero" style="width:100%; font-size:0.8rem; background:#2c3e50;" onclick="aggiungiModificatoreCustom()">+ Aggiungi modificatore</button>
                </div>
                <button class="btn-hero" onclick="masterActionStato()" style="width: 100%; margin-top:6px;">Applica Stato</button>
            </div>
        </div>

        <div style="margin-top:20px; border-top:1px solid #333; padding-top:10px;">
            <h3 style="color:#f1c40f;">🧠 Riduci Follia</h3>
            <div style="margin-bottom:10px;">
                <label style="display:block; margin-bottom:4px; color:#ccc;">Personaggio target:</label>
                <select id="master-follia-target" style="width:100%; background:#222; color:white; border:1px solid #444; padding:6px;">
                    <option value="">Seleziona...</option>
                    ${options}
                </select>
            </div>
            <div style="margin-bottom:10px;">
                <label style="display:block; margin-bottom:4px; color:#ccc;">Quantità da ridurre:</label>
                <input type="number" id="master-follia-quantita" min="1" value="1" style="width:100%; background:#222; color:white; border:1px solid #444; padding:6px;">
            </div>
            <button class="btn-hero" onclick="masterRiduciFollia()" style="width:100%;">Riduci Follia</button>
        </div>

        <div style="margin-top:20px; border-top:1px solid #333; padding-top:10px;">
            <h3 style="color:#f1c40f;">🏚️ Magazzino</h3>
            <div id="master-magazzino-editor" style="display:grid; grid-template-columns: repeat(auto-fill, minmax(200px,1fr)); gap:10px;"></div>
        </div>
        <div style="margin-top:12px; display:flex; align-items:center; gap:10px;">
        <button class="btn-hero" onclick="masterAggiungiCadavereRobot()">🤖🪦 +1 Cadavere Robot (${magazzino.cadaveriRobot||0})</button>
<button class="btn-hero" onclick="masterAggiungiCadavereUmano()">💀 +1 Cadavere (${magazzino.cadaveriUmani||0})</button>
</div>
         <div style="margin-top:20px; border-top:1px solid #333; padding-top:10px;">
            <h3 style="color:#f1c40f;">📋 Log Transazioni Magazzino</h3>
            <div id="master-magazzino-log" style="max-height:200px; overflow-y:auto; background:#111; padding:8px; border:1px solid #333; font-size:0.85rem;"></div>
        </div>
        <div style="margin-top:20px; border-top:1px solid #333; padding-top:10px;">
            <h3 style="color:#f1c40f;">👥 Tutti i Personaggi</h3>
            <div id="master-all-chars" style="max-height:200px; overflow-y:auto; background:#111; padding:8px; border:1px solid #333; font-size:0.85rem;"></div>
        </div>

        <div style="margin-top:20px; border-top:1px solid #333; padding-top:10px;">
            <h3 style="color:#f1c40f;">🪦 Cimitero (gestione Master)</h3>
            <div id="master-cimitero-list" style="max-height:220px; overflow-y:auto; background:#111; padding:8px; border:1px solid #333; font-size:0.85rem;"></div>
        </div>

        <div style="margin-top:20px; border-top:1px solid #333; padding-top:10px;">
            <h3 style="color:#f1c40f;">🕐 Debug: Gestione Tempo (Giorno attuale: <span id="master-giorno-attuale">${Math.floor(oreTotali/24)}</span>)</h3>
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                <input type="number" id="master-set-giorno" min="0" placeholder="Vai al giorno..." style="width:140px; background:#222; color:white; border:1px solid #444; padding:6px;">
                <button class="btn-hero" onclick="masterImpostaGiorno()">Imposta Giorno</button>
                <button class="btn-hero" style="background:#c0392b;" onclick="masterRiduciGiorni(10)">-10 Giorni</button>
                <button class="btn-hero" style="background:#c0392b;" onclick="masterRiduciGiorni(50)">-50 Giorni</button>
                <button class="btn-hero" style="background:#c0392b;" onclick="masterRiduciGiorni(100)">-100 Giorni</button>
            </div>
        </div>
    `;

    // Cimitero: ora è vero codice JS eseguito DOPO l'assegnazione di innerHTML
    try {
        const dataCim = await fetch(apiUrl('/api/cimitero'), { headers: buildAuthHeaders() }).then(r => r.json());
        const listEl = document.getElementById('master-cimitero-list');
        if (listEl) {
                    listEl.innerHTML = (dataCim.cimitero || []).map(c => `
                <div style="display:flex; justify-content:space-between; align-items:center; padding:4px 0; border-bottom:1px solid #222;">
                    <span>💀 ${c.nome} ${c.data?.causaMorte ? `(${c.data.causaMorte})` : ''}</span>
                    <div style="display:flex; gap:4px;">
                        <button onclick="masterResuscitaPersonaggio(${c.id}, '${(c.nome || '').replace(/'/g, "\\'")}')" style="background:#27ae60 !important; padding:3px 8px; font-size:0.75rem;">⚡</button>
                        <button onclick="eliminaDefinitivamenteCaduto(${c.id}, '${(c.nome || '').replace(/'/g, "\\'")}')" style="background:#c0392b !important; padding:3px 8px; font-size:0.75rem;">🗑️</button>
                    </div>
                </div>
            `).join('') || '<div style="color:#888;">Cimitero vuoto.</div>';
        }
    } catch (e) { console.warn('Errore caricamento cimitero master:', e); }

    window.modificatoriCorrenti = STATI_PREDEFINITI['Impaurito'].map(m => ({ ...m }));
    disegnaModificatori();
    renderMasterMagazzino();

    try {
        const data = await fetch(apiUrl('/api/characters?all=true'), { headers: buildAuthHeaders() }).then(r => r.json());
        if (data.characters) {
            document.getElementById('master-all-chars').innerHTML = data.characters.map(c => `
                <div style="padding:5px; border-bottom:1px solid #222;">
                    <strong>${c.nome}</strong> (${c.classe}) - User ID: ${c.user_id} - Stamina: ${c.stamina}
                </div>
            `).join('');
        }
    } catch (e) {
        document.getElementById('master-all-chars').innerText = "Errore caricamento personaggi.";
    }
};

window.renderMasterMagazzinoLog = function() {
    const container = document.getElementById('master-magazzino-log');
    if (!container) return;

    const logs = window.magazzino.logMagazzino || [];

    if (logs.length === 0) {
        container.innerHTML = '<div style="color:#888; font-style:italic;">Nessuna transazione registrata di recente.</div>';
        return;
    }

    container.innerHTML = logs.map(l => {
        const dataFormat = new Date(l.time).toLocaleString('it-IT', { day: '2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' });
        const color = l.azione === 'Deposita' ? '#2ecc71' : '#e74c3c';
        const actionIcon = l.azione === 'Deposita' ? '📥' : '📤';
        return `
            <div style="padding:6px; border-bottom:1px solid #222; display:flex; justify-content:space-between; align-items:center;">
                <span><span style="color:#888;">[${dataFormat}]</span> <strong>${l.personaggio}</strong> ha <span style="color:${color};">${l.azione.toLowerCase()}</span> ${l.quantita}x <strong>${l.tipo}</strong></span>
                <span style="font-size:1.2rem;">${actionIcon}</span>
            </div>
        `;
    }).join('');
};

window.apriRiorganizzaAzioni = function(idx) {
    let modal = document.getElementById('modal-riorganizza');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-riorganizza';
        modal.className = 'modal';
        document.body.appendChild(modal);
    }
    renderRiorganizzaModal(idx);
    modal.style.display = 'block';
};

function renderRiorganizzaModal(idx) {
    const p = party[idx];
    const modal = document.getElementById('modal-riorganizza');
    if (!p || !modal) return;
    const azioni = [];
    if (p.azioneCorrente) azioni.push({ ...p.azioneCorrente, corrente: true });
    (p.codaAzioni || []).forEach(a => azioni.push(a));

    let html = `<div class="modal-content" style="max-width:520px;">
        <h2 style="color:#f1c40f;">🔀 Azioni — ${p.nome}</h2>
        <div style="display:grid; gap:8px; text-align:left; margin:12px 0;">`;
    if (!azioni.length) html += `<div style="color:#888;">Nessuna azione programmata.</div>`;
    azioni.forEach((a, i) => {
        html += `<div style="display:flex; justify-content:space-between; align-items:center; background:#111; padding:8px; border:1px solid #333;">
            <span>${i === 0 && a.corrente ? '▶️ ' : ''}${a.tipo.toUpperCase()}${a.subject ? ' ' + a.subject : ''}${a.ricettaNome ? ' ' + a.nomeRicetta : ''} (${a.oreRimanenti}h)${a.corrente ? ' <small style="color:#888;">(in corso)</small>' : ''}</span>
            <div style="display:flex; gap:4px;">
                <button ${i <= 1 ? 'disabled' : ''} onclick="window.spostaAzione(${idx}, ${i}, -1)">▲</button>
                <button ${i === 0 || i === azioni.length - 1 ? 'disabled' : ''} onclick="window.spostaAzione(${idx}, ${i}, 1)">▼</button>
                <button ${a.tipo === 'esplora' ? 'disabled' : ''} title="Annulla azione" style="background:#c0392b !important; color:#fff !important;" onclick="window.annullaAzione(${idx}, ${i})">✕</button>
            </div>
        </div>`;
    });
    html += `</div><div class="modal-footer"><button class="btn-big btn-cancel" onclick="chiudiModal('modal-riorganizza')">CHIUDI</button></div></div>`;
    modal.innerHTML = html;
}

window.spostaAzione = function(idx, posizione, direzione) {
    const p = party[idx];
    if (posizione === 0) return; // l'azione in corso resta fissa
    const codaIdx = posizione - 1;
    const nuovoIdx = codaIdx + direzione;
    if (nuovoIdx < 0 || nuovoIdx >= p.codaAzioni.length) return;
    [p.codaAzioni[codaIdx], p.codaAzioni[nuovoIdx]] = [p.codaAzioni[nuovoIdx], p.codaAzioni[codaIdx]];
    salvaPersonaggio(p);
    renderRiorganizzaModal(idx);
};

// --- Gestione preset + editor modificatori ---

const STATS_DISPONIBILI = ['Forza', 'Destrezza', 'Costituzione', 'Intelligenza', 'Saggezza', 'Carisma'];

window.applicaPresetStato = function() {
    const preset = document.getElementById('master-state-preset').value;
    const nomeInput = document.getElementById('master-state-nome');

    if (preset !== 'Personalizzato...' && nomeInput) {
        nomeInput.value = preset;
    }

    window.modificatoriCorrenti = (STATI_PREDEFINITI[preset] || []).map(m => ({ ...m }));
    disegnaModificatori();
};

window.aggiungiModificatoreCustom = function() {
    window.modificatoriCorrenti.push({ stat: 'Forza', valore: 0 });
    disegnaModificatori();
};

window.rimuoviModificatoreCustom = function(index) {
    window.modificatoriCorrenti.splice(index, 1);
    disegnaModificatori();
};

window.aggiornaModificatoreStat = function(index, nuovoStat) {
    if (window.modificatoriCorrenti[index]) {
        window.modificatoriCorrenti[index].stat = nuovoStat;
    }
};

window.aggiornaModificatoreValore = function(index, nuovoValore) {
    if (window.modificatoriCorrenti[index]) {
        window.modificatoriCorrenti[index].valore = parseInt(nuovoValore) || 0;
    }
};

function disegnaModificatori() {
    const cont = document.getElementById('master-modificatori-list');
    if (!cont) return;

    if (window.modificatoriCorrenti.length === 0) {
        cont.innerHTML = `<div style="color:#888; font-size:0.85rem; font-style:italic;">Nessun modificatore. Aggiungine uno per definire l'effetto dello stato.</div>`;
        return;
    }

    cont.innerHTML = window.modificatoriCorrenti.map((m, i) => `
        <div style="display:flex; gap:6px; align-items:center; background:#111; padding:6px; border:1px solid #333; border-radius:4px;">
            <select style="flex:1; background:#222; color:white; border:1px solid #444; padding:4px;"
                    onchange="aggiornaModificatoreStat(${i}, this.value)">
                ${STATS_DISPONIBILI.map(s => `<option value="${s}" ${s === m.stat ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
            <input type="number" value="${m.valore}" style="width:60px; background:#222; color:white; border:1px solid #444; padding:4px;"
                   onchange="aggiornaModificatoreValore(${i}, this.value)">
            <button onclick="rimuoviModificatoreCustom(${i})" style="padding:4px 8px; background:#c0392b !important; border:none !important;">✕</button>
        </div>
    `).join('');
}

window.disegnaModificatori = disegnaModificatori;

function hasPerk(personaggio, perk) {
    if (!personaggio) return false;
    if (Array.isArray(personaggio.perks)) {
        return personaggio.perks.some(p => {
            const nome = typeof p === 'string' ? p : p?.nome;
            return perkNamesMatch(getPerkBaseName(nome), perk);
        });
    }
    return false;
}
window.hasPerk = hasPerk;

let lastPartyAutoSave = 0;
async function autoSaveParty() {
    const now = Date.now();
    if (now - lastPartyAutoSave < 10000) return;
    lastPartyAutoSave = now;
    if (!navigator.onLine || !party.length) return;

    const user = getCurrentUser();
    if (!user) return;

    for (const personaggio of party) {
        // Salva solo se è master oppure se il personaggio appartiene all'utente
        if (user.role === 'master' || personaggio.user_id === user.id) {
            try {
                await salvaPersonaggioCloud(personaggio);
            } catch (err) {
                console.warn('Auto-save fallito per', personaggio.nome, err?.message || err);
            }
        }
    }
}
function rollDiceNotation(notation) {
    const match = notation.match(/(\d+)d(\d+)([+-]\d+)?/);
    if (!match) return 0;
    const dado = rollDice(parseInt(match[1], 10), parseInt(match[2], 10));
    const mod = match[3] ? parseInt(match[3], 10) : 0;
    return dado + mod;
}

function normalizePerkName(nomePerk) {
    if (nomePerk === undefined || nomePerk === null) return "";
    return String(nomePerk)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function perkNamesMatch(a, b) {
    const left = normalizePerkName(a).toLowerCase();
    const right = normalizePerkName(b).toLowerCase();
    return left === right;
}

function getPerkBaseName(nomePerk) {
    const clean = normalizePerkName(nomePerk);
    if (clean.startsWith("Anziana_")) return "Anziana";
    if (clean.startsWith("Lingue (")) return "Lingue";
    if (clean.startsWith("Ignorante (")) return "Ignorante";
    if (clean.startsWith("Razzista (")) return "Razzista";
    if (clean.startsWith("Sensibilita alle temperature (")) return "Sensibilità alle temperature";
    if (clean.startsWith("Termoregolazione (")) return "Termoregolazione";
    return clean;
}

function renderMasterMagazzino() {
    const container = document.getElementById('master-magazzino-editor');
    if (!container) return;

    const risorse = [
        { key: 'cibo', label: 'Cibo', step: 0.5 },
        { key: 'acqua', label: 'Acqua', step: 0.5 },
        { key: 'conserve', label: 'Conserve', step: 1 },
        { key: 'piattiDeliziosi', label: 'Piatti Deliziosi', step: 1 },
        { key: 'materialiAlchemici', label: 'Mat. Alchemici', step: 1 },
        { key: 'ingranaggi', label: 'Ingranaggi', step: 1 },
        { key: 'medici_base', label: 'Mat. Medici (Base)', step: 1 },
        { key: 'medici_avanzati', label: 'Mat. Medici (Avanzati)', step: 1 },
        { key: 'medici_critici', label: 'Mat. Medici (Critici)', step: 1 },
    ];

    // Blocco Postazione Alchemista: una sola volta, FUORI dal ciclo
    let html = `
        <div style="background:#111; padding:8px; border-radius:4px; display:flex; align-items:center; gap:8px; grid-column: 1 / -1;">
            <label style="flex:1; font-size:0.9rem; color:#ddd;">⚗️ Postazione da Alchimista</label>
            <span style="color:${magazzino.postazioneAlchemica ? '#2ecc71' : '#e74c3c'};">
                ${magazzino.postazioneAlchemica ? 'Presente' : 'Assente'}
            </span>
            <button class="btn-hero" onclick="masterTogglePostazioneAlchemica()" style="padding:4px 8px; font-size:0.8rem;">
                ${magazzino.postazioneAlchemica ? 'Rimuovi' : 'Aggiungi'}
            </button>
        </div>`;

    risorse.forEach(r => {
        let val = 0;
        if (r.key.startsWith('medici_')) {
            const tipo = r.key.replace('medici_', '');
            val = magazzino.materialiMedici?.[tipo] || 0;
        } else {
            val = magazzino[r.key] || 0;
        }
        html += `
            <div style="background:#111; padding:8px; border-radius:4px; display:flex; align-items:center; gap:8px;">
                <label style="flex:1; font-size:0.9rem; color:#ddd;">${r.label}</label>
                <input type="number" id="master-mag-${r.key}" value="${val}" step="${r.step}" style="width:70px; background:#222; color:white; border:1px solid #444; padding:4px;">
                <button class="btn-hero" onclick="masterSetMagazzino('${r.key}')" style="padding:4px 8px; font-size:0.8rem;">Imposta</button>
            </div>
        `;
    });
    container.innerHTML = html;
}

window.masterTogglePostazioneAlchemica = async function() {
    const nuovoStato = !magazzino.postazioneAlchemica;
    if (typeof window.updateMagazzinoFields === 'function') {
        await window.updateMagazzinoFields({ postazioneAlchemica: nuovoStato });
        magazzino.postazioneAlchemica = nuovoStato;
        renderMasterMagazzino();
        if (typeof window.aggiornaInterfaccia === 'function') window.aggiornaInterfaccia();
    }
};

window.masterSetMagazzino = async function(key) {
    const input = document.getElementById(`master-mag-${key}`);
    if (!input) return;
    const val = parseFloat(input.value);
    if (isNaN(val) || val < 0) return;

    const fields = {};
    if (key.startsWith('medici_')) {
        const tipo = key.replace('medici_', '');
        const medici = { ...(magazzino.materialiMedici || {}) };
        medici[tipo] = val;
        fields.materialiMedici = medici;
    } else {
        fields[key] = val;
    }

    if (typeof window.updateMagazzinoFields === 'function') {
        await window.updateMagazzinoFields(fields);
        // Aggiorna il valore visualizzato
        const newVal = key.startsWith('medici')
            ? magazzino.materialiMedici?.[key.replace('medici_', '')]
            : magazzino[key];
        input.value = newVal || 0;
        if (typeof renderMasterMagazzino === 'function') renderMasterMagazzino();
        if (typeof window.aggiornaInterfaccia === 'function') window.aggiornaInterfaccia();
    } else {
        alert('Funzione updateMagazzinoFields non disponibile. Verifica che magazzino-ui.js sia caricato.');
    }
};

function perkObjectName(perk) {
    if (!perk) return "";
    if (typeof perk === 'string') return normalizePerkName(perk);
    if (typeof perk === 'object' && perk && perk.nome) return normalizePerkName(perk.nome);
    return "";
}

function getPerkCount(personaggio, nomePerk) {
    if (!personaggio || !Array.isArray(personaggio.perks)) return 0;
    const target = getPerkBaseName(nomePerk);
    return personaggio.perks.filter(perk => perkNamesMatch(getPerkBaseName(perkObjectName(perk)), target)).length;
}

function rimuoviEffettiCollateraliPerk(p, perkRimosso) {
    if (!p || !perkRimosso) return;
    const nome = perkObjectName(perkRimosso);
    const baseName = getPerkBaseName(nome);
    const specificName = typeof perkRimosso === 'object' && perkRimosso && perkRimosso.nome ? perkRimosso.nome : nome;

    if (baseName === 'Obeso' || baseName === 'Sovrappeso') {
        if (p.pesoCorporeo) p.pesoCorporeo.usiCuscinetto = null;
    }
    if (baseName === 'Alchemico') {
        p.masteries = (p.masteries || []).filter(m => String(m).toLowerCase() !== 'natura');
    }
    if (baseName === 'Bimbi') {
        p.masteries = (p.masteries || []).filter(m => String(m).toLowerCase() !== 'cucina');
    }
    if (baseName === 'Soldato' && Array.isArray(p.soldatoArmiScelte)) {
        p.soldatoArmiScelte.forEach(cat => {
            if (p.armiLivello && typeof p.armiLivello[cat] === 'number') {
                p.armiLivello[cat] = Math.max(0, p.armiLivello[cat] - 1);
            }
        });
        p.soldatoArmiScelte = null;
    }
    if (baseName === 'Autoctono') {
        p.lingue = (p.lingue || []).filter(l => l !== 'Eklesti');
    }
    if (baseName === 'Artista' && specificName === 'Artista' && p.perks) {
        const musica = p.perks.filter(pp => getPerkBaseName(perkObjectName(pp)) === 'Orecchio Fino');
        if (musica.length) {
            p.perks = p.perks.filter(pp => getPerkBaseName(perkObjectName(pp)) !== 'Orecchio Fino');
        }
    }
    if (baseName === 'Artista' && perkRimosso && perkRimosso.specializzazione === 'Musicista' && p.perks) {
        p.perks = p.perks.filter(pp => getPerkBaseName(perkObjectName(pp)) !== 'Orecchio Fino');
    }
    if (baseName === 'Lingue' && specificName.startsWith('Lingue (')) {
        const lingua = specificName.replace(/^Lingue \(/, '').replace(/\)$/, '');
        if (lingua && Array.isArray(p.lingue)) {
            p.lingue = p.lingue.filter(l => l !== lingua);
        }
    }
    if (baseName === 'Razzista') {
        const match = /\(([^)]+)\)$/.exec(specificName);
        const razza = match ? match[1] : null;
        if (razza && Array.isArray(p.perks)) {
            p.perks = p.perks.filter(pp => {
                const thisName = perkObjectName(pp);
                const thisBase = getPerkBaseName(thisName);
                if (thisBase !== 'Razzista') return true;
                const thisMatch = /\(([^)]+)\)$/.exec(thisName);
                return !(thisMatch && thisMatch[1] === razza);
            });
        }
    }
    if (baseName === 'Misogino/Androfobico' || baseName === 'Misogino/Misandrico') {
        if (Array.isArray(p.perks)) {
            p.perks = p.perks.filter(pp => getPerkBaseName(perkObjectName(pp)) !== 'Misogino/Androfobico' && getPerkBaseName(perkObjectName(pp)) !== 'Misogino/Misandrico');
        }
    }
    if (baseName === 'Anziana') {
        if (Array.isArray(p.perks)) {
            p.perks = p.perks.filter(pp => getPerkBaseName(perkObjectName(pp)) !== 'Anziana');
        }
    }
    if (baseName === 'Scienziato Pazzo' && Array.isArray(p.perks)) {
        p.perks = p.perks.filter(pp => getPerkBaseName(perkObjectName(pp)) !== 'Scienziato Pazzo');
    }
}

// ========================= SISTEMA PROPOSTE =========================
window._proposte = window._proposte || [];

async function sincronizzaProposteDalServer() {
    try {
        const res = await fetch(apiUrl('/api/proposte'), { headers: buildAuthHeaders() });
        if (!res.ok) return;
        const data = await res.json();
        window._proposte = (data.proposte || []).map(r => ({
            id: r.id, mittenteId: r.mittente_id, destinatarioId: r.destinatario_id, tipo: r.tipo,
            dati: (() => { try { return JSON.parse(r.dati || '{}'); } catch { return {}; } })(),
            stato: r.stato, scade_il: new Date(r.scade_il).getTime()
        }));
        renderProposte();
        const u = getCurrentUser();
        if (u && u.role === 'master') await eseguiProposteAccettate();
    } catch (e) { /* offline: tiene la cache */ }
}
window.sincronizzaProposteDalServer = sincronizzaProposteDalServer;

function inviaProposta(mittenteId, destinatarioId, tipo, dati) {
    const mittente = party.find(p => p.id === mittenteId);
    const destinatario = party.find(p => p.id === destinatarioId);
    if (!mittente || !destinatario) { console.error('Mittente/destinatario non trovato.'); return null; }

    const user = getCurrentUser();
    const isMaster = user && user.role === 'master';
    const stessoGiocatore = mittente.user_id === destinatario.user_id && mittente.user_id === user?.id;
    const id = `prop-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    const proposta = { id, mittenteId, destinatarioId, tipo, dati, stato: 'in_attesa', scade_il: Date.now() + 120000 };

    if (stessoGiocatore || isMaster) {            // auto-accettata, mai sul server
        proposta._locale = true;
        window._proposte.push(proposta);
        accettaProposta(id);
        return id;
    }
    window._proposte.push(proposta);
    fetch(apiUrl('/api/proposte'), {
        method: 'POST',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ id, mittenteId, destinatarioId, tipo, dati })
    }).catch(e => console.warn('Invio proposta fallito:', e));
    mostraNotificaInAlto(`📨 Proposta da ${mittente.nome}: ${tipo}`, 'info');
    renderProposte();
    return id;
}

async function rispondiProposta(prop, risposta) {
    if (prop._locale) return true;
    try {
        const res = await fetch(apiUrl(`/api/proposte/${encodeURIComponent(prop.id)}/rispondi`), {
            method: 'POST',
            headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ risposta })
        });
        if (!res.ok) {
            mostraNotificaInAlto('Proposta già gestita o scaduta.', 'avviso');
            await sincronizzaProposteDalServer();
            return false;
        }
        return true;
    } catch (e) { return false; }
}

let _eseguendoProposte = false;
async function claimProposta(id) {
    try {
        const r = await fetch(apiUrl(`/api/proposte/${encodeURIComponent(id)}/esegui`), { method: 'POST', headers: buildAuthHeaders() });
        return r.ok;
    } catch { return false; }
}

async function eseguiProposteAccettate() {
    if (_eseguendoProposte) return;
    _eseguendoProposte = true;
    try {
        const gruppiFatti = new Set();
        for (const prop of window._proposte.filter(p => p.stato === 'accettata')) {
            if (prop.tipo === 'artificeria-gruppo') {
                const gid = prop.dati.groupId;
                if (gruppiFatti.has(gid)) continue;
                const membri = window._proposte.filter(q => q.dati && q.dati.groupId === gid);
                const attesi = (prop.dati.consensoIds || []).length;
                if (membri.length !== attesi || !membri.every(q => q.stato === 'accettata')) continue;  // aspetta tutti
                gruppiFatti.add(gid);
                const esiti = await Promise.all(membri.map(m => claimProposta(m.id)));
                if (esiti.every(Boolean)) eseguiAzioneProposta(prop);
                continue;
            }
            if (await claimProposta(prop.id)) eseguiAzioneProposta(prop);
        }
        window._proposte = window._proposte.filter(p => p.stato === 'in_attesa');
        renderProposte();
    } finally { _eseguendoProposte = false; }
}
window.eseguiProposteAccettate = eseguiProposteAccettate;

async function accettaProposta(id) {
    const prop = window._proposte.find(p => p.id === id);
    if (!prop || prop.stato !== 'in_attesa') return;
    if (!(await rispondiProposta(prop, 'accetta'))) return;
    prop.stato = 'accettata';
    if (prop._locale) {
        window._proposte = window._proposte.filter(p => p.id !== id);
        renderProposte();
        eseguiAzioneProposta(prop);
        return;
    }
    renderProposte();
    const u = getCurrentUser();
    if (u && u.role === 'master') await eseguiProposteAccettate();
    else mostraNotificaInAlto('Proposta accettata: la avvierà il Master.', 'successo');
}

async function rifiutaProposta(id) {
    const prop = window._proposte.find(p => p.id === id);
    if (!prop || prop.stato !== 'in_attesa') return;
    if (!(await rispondiProposta(prop, 'rifiuta'))) return;
    const mittente = party.find(p => p.id === prop.mittenteId);
    mostraNotificaInAlto(`❌ Proposta rifiutata (${mittente?.nome || '?'}).`, 'avviso');
    window._proposte = window._proposte.filter(p => p.id !== id);
    renderProposte();
}

async function verificaProposteInSospeso() {
    await sincronizzaProposteDalServer();
    const pending = window._proposte.filter(p => (p.stato === 'in_attesa' || p.stato === 'accettata') && !p.eseguita);
    if (!pending.length) return true;
    const nomi = pending.map(p => {
        const mitt = party.find(pp => pp.id === p.mittenteId);
        const dest = party.find(pp => pp.id === p.destinatarioId);
        return `${mitt?.nome || '?'} → ${dest?.nome || '?'} (${p.tipo})`;
    }).join('\n');
    alert(`⚠️ ${pending.length} proposte in sospeso:\n${nomi}\n\nAttendi che vengano gestite prima di avanzare il tempo.`);
    return false;
}

function eseguiAzioneProposta(prop) {
    const mittente = party.find(p => p.id === prop.mittenteId);
    const destinatario = party.find(p => p.id === prop.destinatarioId);

    if (!mittente || !destinatario) {
        console.error('Personaggi non trovati per l\'esecuzione della proposta.');
        return;
    }

    switch (prop.tipo) {
        case 'esplorazione':
            const compagni = prop.dati.compagni || [];
            if (!compagni.includes(destinatario.id)) {
                compagni.push(destinatario.id);
            }
            avviaEsplorazioneGruppo(mittente, compagni.map(id => party.find(p => p.id === id)).filter(Boolean), prop.dati.pericolo, prop.dati.pericoloIdx);
            break;

        case 'alchimia':
            avviaCreazione_AlchimiaConCollaboratore(mittente, destinatario, prop.dati.nomeRicetta, prop.dati.grado, prop.dati.cdEffettiva);
            break;

             case 'artificeria-gruppo': {
            const d = prop.dati;
            const leaderP = party.find(p => p.id === d.leaderId);
            const base = window.getArtificerRecipeById(d.ricettaId);
            if (!leaderP || !base) break;
            const ricetta = Object.assign({}, base, d.timeOverride ? { time: d.timeOverride } : {});
            if (d.robotTargetId) ricetta._robotTargetId = d.robotTargetId;
            const idxs = (d.collaboratori || []).map(id => party.findIndex(p => p.id === id)).filter(i => i !== -1);
            window.eseguiCreazioneArtificeria(leaderP, idxs, ricetta, d.costoIngranaggi, d.isSmontaggio, d.dettagliExtra, d.costoBase);
            break;
        }
        case 'cerimonia-becchino': {
            const az = [mittente.azioneCorrente, ...(mittente.codaAzioni || [])].find(a => a && a.idCerimonia === prop.dati.idCerimonia);
            if (az) {
                az.partecipanti = az.partecipanti || [];
                if (!az.partecipanti.includes(destinatario.id)) az.partecipanti.push(destinatario.id);
                salvaPersonaggioCloud(mittente);
                mostraNotificaInAlto(`${destinatario.nome} parteciperà alla cerimonia.`, 'info');
            }
            break;
        }
        case 'intrattieni': {
            if (!destinatario.azioneCorrente) {
                destinatario.azioneCorrente = {
                    tipo: 'intrattieni',
                    oreTotali: 2,
                    oreRimanenti: 2
                };
                salvaPersonaggioCloud(destinatario);
                aggiornaInterfaccia();
            }
            break;
        }
             case 'smantellamento-robot': {
            destinatario.azioneCorrente = null;
            destinatario.codaAzioni = [];
            destinatario._inSmantellamento = true;
            mostraNotificaInAlto(`${destinatario.nome} ha accettato: smantellamento in corso...`, 'avviso');
            window.eseguiSmantellamentoRobot(mittente, destinatario, false);
            break;
        }
         case 'cerimonia-becchino': {
            const cerimonia = window._cerimonieBecchino && window._cerimonieBecchino[prop.dati.idCerimonia];
            if (cerimonia) {
                cerimonia.partecipanti.add(destinatario.id);
                mostraNotificaInAlto(`${destinatario.nome} parteciperà alla cerimonia.`, 'info');
            }
            break;
        }
                case 'musicista': {
            if (!destinatario.azioneCorrente) {
                const modCar = mittente.getStatDettagliata('Carisma').mod;
                destinatario.azioneCorrente = {
                    tipo: 'intrattieni_musica',
                    modCar: mittente.getStatDettagliata('Carisma').mod,
                    oreTotali: 2,
                    oreRimanenti: 2
                };
                salvaPersonaggioCloud(destinatario);
                aggiornaInterfaccia();
            }
            break;
        }

        default:
            console.warn('Tipo di proposta non riconosciuto:', prop.tipo);
    }
    
}

const MEDICINA_LIVELLI = [
    { livello: 0, effetto: "Nessuna conoscenza specifica; usi base con medicine improvvisate.", costo: 0 },
    { livello: 1, effetto: "Preparazione semplice e medicazioni di base.", costo: 0 },
    { livello: 2, effetto: "Interventi di primo soccorso più efficaci.", costo: 1 },
    { livello: 3, effetto: "Trattamenti avanzati per ferite moderate.", costo: 2 },
    { livello: 4, effetto: "Cura efficiente delle malattie e medicazioni complesse.", costo: 3 },
    { livello: 5, effetto: "Padronanza totale della medicina da campo.", costo: 4 }
];

const TABELLA_ARMI = [
    { nome: 'Lame leggere', descrizione: 'Colpo veloce, critici più frequenti, richiede livello precedente.', livelloBase: 1 },
    { nome: 'Mazze e armi contundenti', descrizione: 'Infligge danno robusto e stordisce, richiede livello precedente.', livelloBase: 1 },
    { nome: 'Archi', descrizione: 'Attacchi a distanza; capacità di tiro e penetranza.', livelloBase: 1 },
    { nome: 'Balestre', descrizione: 'Colpi potenti a distanza, lentezza compensata da danno maggiore.', livelloBase: 1 },
    { nome: 'Armi con l\'asta', descrizione: 'Portata extra e controllo della creatura in mischia.', livelloBase: 1 },
    { nome: 'Armi da fuoco', descrizione: 'Danno esplosivo, richiede rinculo e mira stabilizzata.', livelloBase: 1 },
    { nome: 'Rampini e fruste', descrizione: 'Controllo del campo e disarmo; utile sui bersagli mobili.', livelloBase: 1 }
];

function renderProposte() {
    const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
    if (!user) return;
    const masterModal = document.getElementById('modal-master-panel');
    if (masterModal && masterModal.style.display !== 'none' && masterModal.style.display !== '') {
        return;
    }
    const containers = [
        document.getElementById('proposte-list'),
        document.getElementById('proposte-panel')
    ].filter(Boolean);
    if (!containers.length) return;

    const proposte = (window._proposte || []).filter(prop => {
        if (user.role === 'master') return prop.stato === 'in_attesa' || prop.stato === 'accettata';
        return Number(prop.mittenteId) === Number(user.id) || Number(prop.destinatarioId) === Number(user.id);
    });

    const html = proposte.length
        ? proposte.map(prop => {
            const mitt = party.find(p => p.id === prop.mittenteId);
            const dest = party.find(p => p.id === prop.destinatarioId);
            const testo = prop.tipo.replace(/-/g, ' ');
            return `
                <div style="border:1px solid #444; background:#171717; padding:8px; margin-bottom:8px; border-radius:6px;">
                    <strong>${mitt?.nome || '?'} → ${dest?.nome || '?'}</strong><br>
                    <small>${testo}</small><br>
                    <small style="color:#aaa;">Stato: ${prop.stato}</small>
                    ${user.role !== 'master' ? '' : `<div style="margin-top:6px; display:flex; gap:6px;">
                        <button onclick="accettaProposta('${prop.id}')">Accetta</button>
                        <button onclick="rifiutaProposta('${prop.id}')">Rifiuta</button>
                    </div>`}
                </div>`;
        }).join('')
        : '<div style="color:#aaa; padding:8px;">Nessuna proposta in sospeso.</div>';

    containers.forEach(el => {
        el.innerHTML = html;
    });
}

window._proposteInSospeso = new Map(); // key: idProposta, value: {mittente, destinatario, tipo, dati, scadenza}

// --- UTILITY: COLORI BARRE ---
function getColoreBarra(percentuale) {
    if (percentuale > 80) return "#2ecc71"; // Verde
    if (percentuale > 50) return "#f1c40f"; // Giallo
    if (percentuale > 25) return "#e67e22"; // Arancione
    if (percentuale > 5)  return "#e74c3c"; // Rosso
    return "#000000";                       // Nero
}

function getBarra(val, max, color) {
    const percent = max > 0 ? Math.max(0, Math.min(100, (val / max) * 100)) : 0;
    return `
        <div class="stat-bar" style="background:#111; margin:6px 0; border:1px solid #333;">
            <div class="bar-fill" style="width:${percent}%; background:${color};"></div>
        </div>`;
}
// --- NUOVA LOGICA: PASSA TEMPO GLOBALE (L'unico modo per far scorrere il tempo) ---
async function passaTempoGlobale() {
    const user = getCurrentUser();
    if (!user || user.role !== 'master') {
        alert('Solo il Master può far avanzare il tempo.');
        return;
    }
    console.log('[ATTENDI] ruolo utente:', user.role, '| proposte pendenti:', window._proposte.filter(p=>p.stato==='in_attesa').length);
    if (!(await verificaProposteInSospeso())) {
        return;
    }

    let oreInput = prompt("Quante ore vuoi far passare nel mondo?", "1");
    let ore = parseInt(oreInput);
    if (isNaN(ore) || ore <= 0) return;

       const giornoPrecedente = Math.floor(oreTotali / 24);
    oreTotali += ore;
    window.oreTotali = oreTotali;
    window._tempoInCorso = Date.now() + 15000;
    const giornoAttuale = Math.floor(oreTotali / 24);

    // Frigorifero
    const haFrigo = magazzino.congegniFissi.some(c => c.nome === 'Frigorifero');
    const scortaProtetta = haFrigo ? Math.min(50, magazzino.cibo) : 0;
    const ciboEsposto = Math.max(0, magazzino.cibo - scortaProtetta);
    const probDegrado = haFrigo ? 0.25 / 6 : 0.25;

    for (let giorno = giornoPrecedente + 1; giorno <= giornoAttuale; giorno++) {
        if (ciboEsposto > 0 && Math.random() < probDegrado) {
            const perduto = Math.min(ciboEsposto, rollDice(1, 6));
            let ciboPersoDefinitivo = perduto;

            if (magazzino.conserve > 0) {
                const ridotto = perduto / 2;
                magazzino.conserve = Math.max(0, magazzino.conserve - 1);
                magazzino.cibo = Math.max(0, magazzino.cibo - ridotto);
                ciboPersoDefinitivo = ridotto;
                alert(`Una conserva ha ridotto il degrado: perso solo ${ridotto.toFixed(1)} cibo, consumata 1 conserva.`);
                registraEventoCampoCorrente(`Una conserva ha limitato il degrado: persi ${ridotto.toFixed(1)} cibo.`, 'avviso');
            } else {
                magazzino.cibo = Math.max(0, magazzino.cibo - perduto);
                alert(`Attenzione: il cibo è andato a male o è stato mangiato da animali! Perduti ${perduto.toFixed(1)} unità di cibo.`);
                registraEventoCampoCorrente(`Cibo andato a male o rubato dagli animali: persi ${perduto.toFixed(1)} cibo.`, 'pericolo');
            }

            const generatoAvariato = ciboPersoDefinitivo * 0.5;
            magazzino.ciboAvariato += generatoAvariato;
            alert(`Il 50% del cibo andato a male (${generatoAvariato.toFixed(1)} unità) è stato recuperato come Cibo Avariato.`);
        }

        if (magazzino.piattiDeliziosi > 0 && Math.random() < 0.40) {
            const perduti = Math.min(magazzino.piattiDeliziosi, rollDice(1, 4));
            magazzino.piattiDeliziosi = Math.max(0, magazzino.piattiDeliziosi - perduti);
            if (perduti > 0) {
                alert(`Attenzione: ${perduti} piatto/i delizioso/i si sono degradati durante il giorno ${giorno}.`);
                registraEventoCampoCorrente(`${perduti} piatto/i delizioso/i degradati nel giorno ${giorno}.`, 'avviso');
            }
        }
    }

    if (haFrigo) {
        if (magazzino.batterie >= 2) {
            magazzino.batterie -= 2;
        } else {
            alert('⚠️ Frigorifero senza batterie – si è spento!');
            registraEventoCampoCorrente('Il frigorifero è rimasto senza batterie e si è spento.', 'pericolo');
        }
    }

    for (let i = party.length - 1; i >= 0; i--) {
        const p = party[i];
        if (typeof p.resetDailyStudy === 'function') p.resetDailyStudy(oreTotali);
        const causaMorte = (typeof p.tickOre === 'function') ? p.tickOre(ore) : null;
           if (causaMorte) {
            annullaEsplorazionePerMorte(p);
                        const giorniSopravvissuto = giornoAttuale - (p.giornoInizio || 0);
            p.causaMorte = causaMorte;
            p.giorniSopravvissuto = giorniSopravvissuto;
            p.giornoMorte = giornoAttuale;
            p.oraMorteGioco = oreTotali;

            queueCommand({
                type: 'markDead',
                personaggioId: p.id,
                data: p
            });

            alert(`CONDOGLIANZE: ${p.nome} è morto per ${causaMorte}.`);
            registraEventoCampoCorrente(`È morto per ${causaMorte} dopo ${giorniSopravvissuto} giorni.`, 'pericolo', p.nome);
            if (p.isRobot) magazzino.cadaveriRobot = (magazzino.cadaveriRobot || 0) + 1;
            else magazzino.cadaveriUmani = (magazzino.cadaveriUmani || 0) + 1;
            window.updateMagazzinoFields({ cadaveriRobot: magazzino.cadaveriRobot, cadaveriUmani: magazzino.cadaveriUmani });
            party.splice(i, 1);
            if (typeof chiudiScheda === 'function') chiudiScheda();
        }else {
            processAutomaticActions(p);
        }
    }
        window.updateMagazzinoFields({
        cibo: magazzino.cibo, ciboAvariato: magazzino.ciboAvariato, conserve: magazzino.conserve,
        piattiDeliziosi: magazzino.piattiDeliziosi, acqua: magazzino.acqua, batterie: magazzino.batterie
    });
    aggiornaInterfaccia();
}


// --- AGGIORNAMENTO INTERFACCIA PRINCIPALE ---
export function aggiornaInterfaccia() {
    if (window._isUpdatingUI) return;
    window._isUpdatingUI = true;
    try {
        // Controllo morte immediato
        for (let i = party.length - 1; i >= 0; i--) {
            const p = party[i];
            if (p.puntiFeritaReali <= 0 && !p.isRobot) {
                p.causaMorte = p.causaMorte || "emorragia";
                const giornoAttuale = Math.floor(oreTotali / 24);
                p.giorniSopravvissuto = giornoAttuale - (p.giornoInizio || 0);
                p.giornoMorte = giornoAttuale;
                p.oraMorteGioco = oreTotali;

                fetch(apiUrl(`/api/personaggi/${p.id}`), {
                    method: 'PUT',
                    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
                    body: JSON.stringify({ data: JSON.stringify(p), status: 'morto' })
                }).catch(err => console.warn('Errore salvataggio morte automatica:', err));

                alert(`NOTIZIA ESALATA: ${p.nome} è deceduto per ${p.causaMorte}.`);
                magazzino.cadaveriUmani = (magazzino.cadaveriUmani || 0) + 1;
                window.updateMagazzinoFields({ cadaveriUmani: magazzino.cadaveriUmani });
                party.splice(i, 1);
                try {
                    const modal = document.getElementById('modal-scheda');
                    if (modal && modal.style.display === 'block') {
                        const h2 = modal.querySelector('h2');
                        if (h2 && h2.innerText.toLowerCase() === p.nome.toLowerCase()) {
                            chiudiScheda();
                        }
                    }
                } catch (e) {}
                if (typeof chiudiScheda === 'function') chiudiScheda();
            } else if (p.isRobot && p.robotPF <= 0) {
                // Logica robot distrutto se necessaria
            }
        }

        if (typeof window.oreTotali === 'number') {
            oreTotali = window.oreTotali;
        }
        const giornoAttuale = Math.floor(oreTotali / 24);
        const oraAttuale = Math.floor(oreTotali % 24);
        // Aggiornamento display magazzino
        document.getElementById('display-giorno').innerText = giornoAttuale;
        document.getElementById('display-ora').innerText = `${oraAttuale < 10 ? '0' : ''}${oraAttuale}:00`;
        document.getElementById('display-cibo').innerText = (magazzino.cibo || 0).toFixed(1);
        const conserveDisplay = document.getElementById('display-conserve');
        if (conserveDisplay) conserveDisplay.innerText = magazzino.conserve || 0;
        const deliziosiDisplay = document.getElementById('display-piatti-deliziosi');
        if (deliziosiDisplay) deliziosiDisplay.innerText = magazzino.piattiDeliziosi || 0;
        const ciboAvariatoDisplay = document.getElementById('display-cibo-avariato');
        if (ciboAvariatoDisplay) ciboAvariatoDisplay.innerText = (magazzino.ciboAvariato || 0).toFixed(1);
        document.getElementById('display-acqua').innerText = (magazzino.acqua || 0).toFixed(1);
        document.getElementById('display-alchemici').innerText = magazzino.materialiAlchemici || 0;
        document.getElementById('display-ingranaggi').innerText = magazzino.ingranaggi || 0;
        document.getElementById('display-medici-base').innerText = (magazzino.materialiMedici || {}).base || 0;
        document.getElementById('display-medici-avanzati').innerText = (magazzino.materialiMedici || {}).avanzati || 0;
        document.getElementById('display-medici-critici').innerText = (magazzino.materialiMedici || {}).critici || 0;
        const cadUmaniDisplay = document.getElementById('display-cadaveri-umani');
        if (cadUmaniDisplay) cadUmaniDisplay.innerText = magazzino.cadaveriUmani || 0;
        const cadRobotDisplay = document.getElementById('display-cadaveri-robot');
        if (cadRobotDisplay) cadRobotDisplay.innerText = magazzino.cadaveriRobot || 0;

        const container = document.getElementById('party-container');
        const openDetailsKeys = new Set();
        container.querySelectorAll('details.action-dropdown[open]').forEach(d => {
            const card = d.closest('.card-personaggio');
            const nome = card?.dataset?.nome;
            const summary = d.querySelector('summary')?.textContent?.trim();
            if (nome && summary) openDetailsKeys.add(`${nome}::${summary}`);
        });

        container.innerHTML = "";

        // Barra assistenza (invariata)
        const assistStatus = window.assistenzaSelezionata ?
            `<div style="margin-bottom:12px; display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
                <button class="btn-hero" onclick="apriAiutoModal()">🤝 Aiuta qualcuno</button>
                <div style="flex:1; min-width:220px; color:#f1c40f;">Assistente selezionato: <strong>${party[assistenzaSelezionata.idx]?.nome || 'Nessuno'}</strong> per <strong>${assistenzaSelezionata.tipo}</strong></div>
                <button class="btn-big" style="background:#c0392b;" onclick="annullaAssistente()">Annulla assistenza</button>
            </div>` :
            `<div style="margin-bottom:12px; display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
                <button class="btn-hero" onclick="apriAiutoModal()">🤝 Aiuta qualcuno</button>
            </div>`;
        container.innerHTML = assistStatus;

        // Applica effetti dei perk
        party.forEach(papply => { if (typeof applyPerkEffects === 'function') applyPerkEffects(papply); });

        // Determina ruolo utente
        const user = getCurrentUser();
        const isMaster = user && user.role === 'master';
        const isGuest = window.guestMode || (user && user.role === 'ospite');

        party.forEach((p, idx) => {
            const isOwner = user && p.user_id === user.id;
            const canView = true; // Tutti possono vedere la card
            const canSeeStats = isMaster || isOwner; // Solo master o proprietario vedono le barre
            const canManage = isMaster || isOwner;            // può eseguire azioni

            const repairPotential = p.isRobot ? Math.max(0, (p.robotRepairTotalLimit || 50) - (p.robotRepairTotalDone || 0)) : 0;
            let barsHtml = "";
            if (!canSeeStats) {
                barsHtml = `<div style="font-size:0.8rem; color:#666; font-style:italic;">Statistiche protette</div>`;
            } else if (p.isRobot) {
                barsHtml = `
                    <div style="font-size:0.72em; color:#f1c40f; margin-top:4px; line-height:1.4;">
                        <div>🤖 PF Robotici: ${p.robotPF} / ${p.robotPFMax}</div>
                        <div>🔋 Batteria Arcana: ${Number(p.batteryHours || 0).toFixed(1)}h / ${Number(p.batteryHoursMax || 0).toFixed(0)}h</div>
                        <div>🛠️ Riparazioni residue: ${repairPotential} PF</div>
                    </div>
                `;
            } else {
                const risorse = [
                    { label: "Fame", attuale: p.fame, max: 14 },
                    { label: "Sete", attuale: p.sete, max: 4 },
                    { label: "Sonno", attuale: p.sonno, max: 8 },
                    { label: "Stamina", attuale: p.staminaAttuale ?? 0, max: p.staminaMax ?? 10, color: "#f1c40f" }
                ];
                risorse.push({ label: "Follia", attuale: p.follia || 0, max: 20, color: "#3498db" });
                risorse.forEach(r => {
                    let taccheHtml = "";
                    const colore = r.color || getColoreBarra((r.attuale / r.max) * 100);
                    for (let i = 0; i < r.max; i++) {
                        let opacita = 0.2;
                        if (i < Math.floor(r.attuale)) opacita = 1;
                        else if (i === Math.floor(r.attuale)) opacita = 0.2 + (r.attuale % 1) * 0.8;
                        taccheHtml += `<div class="tacca" style="background-color: ${colore}; opacity: ${opacita}; flex: 1; height: 8px; margin: 1px; border-radius: 1px;"></div>`;
                    }
                    barsHtml += `
                        <div style="display: flex; justify-content: space-between; font-size: 0.65em; margin-top: 4px;">
                            <span>${r.label.toUpperCase()}</span>
                            <span>${r.attuale.toFixed(2)} / ${r.max}</span>
                        </div>
                        <div style="display: flex; background: #111; padding: 1px; border: 1px solid #333;">${taccheHtml}</div>
                    `;
                });
            }

            // Stato azione
            let statoAzione = "In attesa";
            if (p.inSpedizione) statoAzione = "<span style='color:#3498db'>🚚 IN SPEDIZIONE</span>";
            else if (p.azioneCorrente) statoAzione = `<span style='color:#f1c40f'>🔨 ${p.azioneCorrente.tipo.toUpperCase()} (${p.azioneCorrente.oreRimanenti}h)</span>`;

            let card = document.createElement('div');
            card.className = `card-personaggio ${p.inSpedizione ? 'spedizione-active' : ''}`;
            card.dataset.nome = p.nome;

            let headerHtml = `
                <div class="card-header" style="position:relative;">
                    <h3 style="margin:0">${p.nome}</h3>
                    <div style="font-size:0.75em; color:#aaa;">👤 ${p.ownerUsername || 'Sconosciuto'}</div>
                    ${canManage ? `<span class="fatica-badge">Fatic. ${p.faticaTotale}</span>` : ''}
                    
                    ${isMaster ? `<button onclick="masterEliminaPersonaggio(${idx})" title="Elimina personaggio"
                        style="position:absolute; top:0; right:0; background:#c0392b !important; border:1px solid #c0392b !important; padding:4px 8px; font-size:0.75rem;">🗑️</button>` : ''}
                    
                    ${isMaster ? `<button onclick="masterAggiungiOggetto(${idx})" title="Aggiungi oggetto"
                        style="position:absolute; top:-26px; right:2.2rem; background:#27ae60 !important; border:1px solid #27ae60 !important; padding:4px 8px; font-size:0.75rem;">🎁</button>` : ''}
                    
                    ${isMaster ? `<button onclick="masterDaiLibro(${idx})" title="Dai libro"
                        style="position:absolute; top:-26px; right:5.4rem; background:#8e44ad !important; border:1px solid #8e44ad !important; padding:4px 8px; font-size:0.75rem;">📖</button>` : ''}
                    
                    <!-- NUOVO PULSANTE CAMBIO PROPRIETÀ -->
                    ${isMaster ? `<button onclick="masterCambiaProprieta(${idx})" title="Cambia Proprietario"
                        style="position:absolute; top:-26px; right:8.6rem; background:#3498db !important; border:1px solid #3498db !important; padding:4px 8px; font-size:0.75rem;">👤</button>` : ''}
                </div>
            `;

            let detailsHtml = '';

            if (canView) {
                const showFullDetails = canManage;

                detailsHtml = `
                    ${showFullDetails ? (p.isRobot ? `
                        <div style="font-size:0.8em; margin-bottom:4px;">
                            <strong>PF Robotici:</strong> ${p.robotPF} / ${p.robotPFMax} - ${p.woundState}
                        </div>
                        ${getBarra(p.robotPF, p.robotPFMax, '#c0392b')}
                        <div style="font-size:0.75em; margin-bottom:6px; color:#aaa;">🔋 Batteria Arcana: ${Number(p.batteryHours || 0).toFixed(1)}h / ${Number(p.batteryHoursMax || 0).toFixed(0)}h</div>
                        <div style="font-size:0.75em; margin-bottom:10px; color:#aaa;">🛠️ Riparazioni residue: ${Math.max(0, (p.robotRepairTotalLimit || 50) - (p.robotRepairTotalDone || 0))} PF</div>
                    ` : `
                        <div style="font-size:0.75em; margin-bottom:6px; color:#aaa;">🏃 Velocità: ${p.velocitaAttuale}m</div>
                        <div style="font-size:0.8em; margin-bottom:4px;">
                            <strong>PF Reali:</strong> ${p.puntiFeritaReali} / ${p.puntiFeritaRealiMax} - ${p.woundState}
                        </div>
                        ${getBarra(p.puntiFeritaReali, p.puntiFeritaRealiMax, '#c0392b')}
                        <div style="font-size:0.75em; margin-bottom:10px; color:#aaa;">${p.woundEffectText}</div>
                    `) : `
                        <div style="font-size:0.75em; color:#aaa; margin-bottom:6px;">Azione attuale: <b>${statoAzione}</b></div>
                        <div style="font-size:0.72em; color:#777; font-style:italic;">Dati sensibili nascosti.</div>
                    `}
                    ${showFullDetails ? `
                        <div style="font-size:0.7em; margin-bottom:10px;">Stato: <b>${statoAzione}</b></div>
                        <button onclick="apriRiorganizzaAzioni(${idx})" style="width:100%; margin-top:6px; font-size:0.8rem;">🔀 Riorganizza azioni</button>
                        <div class="mini-bars-container">${barsHtml}</div>
                    ` : ''}
                `;

                if (canManage) {
                    const canUseStudyAction = !p.isRobot && (hasPerk(p, 'Insegnante') || hasPerk(p, 'Studio in compagnia') || hasPerk(p, 'Enciclopedia'));
                    const canUseTrainingAction = !p.isRobot && (hasPerk(p, 'Allenatore') || hasPerk(p, 'Combattente'));
                    const canUseMedicalAction = !p.isRobot && (hasPerk(p, 'Medicina Livello 1') || hasPerk(p, 'Primo soccorso') || hasPerk(p, 'Medico') || (p.livelloMedicina || 0) >= 1);
                    const canUseDecipherAction = (hasPerk(p, 'Traduttore') || hasPerk(p, 'Lingue'));

                    // --- Pulsanti di azione (solo per proprietario/master) ---
                        detailsHtml += `
                        <div style="display:flex; gap:4px; margin-bottom:10px;">
                            <button class="btn-big" style="flex:1; background:#8e44ad;" onclick="apriDocumentiPersonaggio(${idx})">📜 Doc</button>
                            <button class="btn-big" style="flex:1; background:#2980b9;" onclick="apriStatiPersonaggio(${idx})">✨ Stati</button>
                            <button class="btn-big guest-allow" style="flex:1; background:#16a085;" onclick="apriInventario(${idx})">🎒 Inventario</button>
                            ${isMaster ? `<button class="btn-big" style="flex:1; background:#d35400;" onclick="masterCambiaCampoPersonaggio(${idx})">🔀 Campo</button>` : ''}
                            ${isMaster ? `<button class="btn-big" style="flex:1; background:#7d3c98;" onclick="apriDaiDocumentoModal(${p.id}, '${String(p.nome).replace(/'/g, "\\'")}')">📄 Dai documento</button>` : ''}
                        </div>
                        <button onclick="apriScheda(${idx})" style="width:100%; margin-bottom:10px;">Visualizza Scheda</button>
                        <div class="action-dropdowns" style="margin-top: 12px; display:grid; gap:6px;">
                            <details class="action-dropdown">
                                <summary>SOPRAVVIVI</summary>
                                <div class="dropdown-buttons">
                                    ${p.isRobot ? `
                                        <button onclick="assorbiMagia(${idx})">Assorbi</button>
                                        ${user && user.role === 'master' ? `<button onclick="masterConsumaBatteria(${idx})" style="background:#d35400; color:white;">🔋 Consuma Batteria</button>` : ''}
                                        ${hasPerk(p, 'Biocarburante') ? `<button onclick="nutriBiocarburante(${idx})" style="background:${p.biocarburanteDeficit ? '#c0392b' : '#27ae60'}; color:white;">${p.biocarburanteDeficit ? '⚠️ Nutri (URGENTE)' : '🍽️ Nutri (Biocarburante)'}</button>` : ''}
                                         ${hasPerk(p, 'Modalità riposo') ? `<button onclick="attivaModalitaRiposo(${idx})">💤 Modalità Riposo</button>` : ''}
                                    ` : `
                                        ${magazzino.cadaveriUmani > 0 ? `<button onclick="rimuoviCadaverePersonaggio(${idx})">${hasPerk(p, 'Becchino') ? `🕯️ Commemora cadavere (${magazzino.cadaveriUmani})` : `🪦 Sbarazzati del cadavere (${magazzino.cadaveriUmani})`}</button>` : ''}
                                        <button onclick="openRisorsaModal(${idx}, 'fame')">Nutri</button>
                                        <button onclick="openRisorsaModal(${idx}, 'sete')">Bevi</button>
                                        <button onclick="openRisorsaModal(${idx}, 'sonno')">Dormi</button>
                                        ${hasPerk(p, 'Artista') ? `<button onclick="apriIntrattieniModal(${idx})">🎭 Intrattieni</button>` : ''}
                                        ${hasPerk(p, 'Fedele') ? `<button onclick="apriPreghieraFedele(${idx})">🙏 Prega</button>` : ''}
                                        ${hasPerk(p, 'Musicista') ? `<button onclick="apriMusicistaModal(${idx})">🎵 Suona</button>` : ''}
                                        <button onclick="apriAumentaFollia(${idx})" style="background:#c0392b; color:white;">🧠 Aumenta Follia</button>
                                        ${hasPerk(p, 'Produrre veleni') ? `<button onclick="produciVeleno(${idx})">🧪 Produci Veleno</button>` : ''}
                                         <button onclick="apriMedica(${idx})" ${canUseMedicalAction ? '' : 'disabled'}>🩹 Medica</button>
                                        <button onclick="apriDiagnosiMalattia(${idx})">🩺 Diagnostica</button>
                                        <button onclick="apriCuraMalattia(${idx})">💊 Cura</button>
                                        ${(p.incantesimi || []).includes('Creare cibo e Acqua') ? `<button onclick="window.lanciaCreaCiboAcqua(${idx})">🍞💧 Crea Cibo e Acqua</button>` : ''}
                                        ${(p.incantesimi || []).includes('Crea o Distruggi Acqua') ? `<button onclick="window.lanciaCreaDistruggiAcqua(${idx})">💧 Crea/Distruggi Acqua</button>` : ''}
                                        ${(p.incantesimi || []).includes('Purificare Cibo e Acqua') ? `<button onclick="window.lanciaPurificareCiboAcqua(${idx})">✨ Purificare Cibo e Acqua</button>` : ''}
                                        ${(p.incantesimi || []).includes('Rianimare') ? `<button onclick="window.lanciaRianimare(${idx})" style="background:#8e44ad; color:white;">⚡ Rianimare</button>` : ''}
                                    `}
                                </div>
                            </details>

                            <details class="action-dropdown">
                                <summary>CREA</summary>
                                <div class="dropdown-buttons">
                                    <button onclick="openCucinaModal(${idx})">Cucina</button>
                                    <button onclick="alchimiaPersonaggio(${idx})">Alchimia</button>
                                    <button onclick="artificeriaPersonaggio(${idx})">Artificeria</button>
                                    <button onclick="apriPergamene(${idx})">📜 Pergamene</button>
                                </div>
                            </details>

                            <details class="action-dropdown">
                            <summary>MIGLIORA</summary>
                            <div class="dropdown-buttons">
                                <button onclick="allenamento(${idx})">Allenamento</button>
                                <button onclick="studio(${idx})">Studio</button>
                                <button onclick="apriDecifra(${idx})">Decifra</button>
                                ${(p.incantesimi || []).includes('Comprensione del Linguaggio') ? `<button onclick="window.lanciaComprensioneLinguaggio(${idx})">🗣️ Comprensione${p._comprensioneLinguaggioFinoA && (window.oreTotali||0) < p._comprensioneLinguaggioFinoA ? ' (attiva)' : ''}</button>` : ''}
                            </div>
                        </details>

                        <details class="action-dropdown">
                            <summary>ESPLORA</summary>
                            <div class="dropdown-buttons">
                            <button onclick="spedisciPersonaggio(${idx})">Spedisci</button>
                            <button onclick="esplora(${idx})">Esplora</button>
                            <button onclick="apriMappaPersonaggio(${idx})">🗺️ Mappa</button>
                            </div>
                        </details>
                    `;
                } else {
                    // --- Visualizzazione ospite: solo lettura ---
                    detailsHtml += `
                        <div style="text-align:center; color:#888; font-style:italic; padding:8px 0;">
                        👁️ Visualizzazione in sola lettura – azioni non disponibili
                        </div>
                        <button class="btn-big guest-allow" style="width:100%; background:#16a085;" onclick="apriInventario(${idx})">🎒 Inventario</button>
                    `;
                }
            } else {
                // Caso limite (utente non autorizzato)
                detailsHtml = `
                    <div style="padding: 20px; text-align: center; color: #666; font-style: italic;">
                        Statistiche e azioni riservate al proprietario
                    </div>
                    <div style="font-size:0.7em; margin-top:10px; text-align:center;">Stato: <b>${p.inSpedizione ? 'In Spedizione' : 'In Rifugio'}</b></div>
                `;
            }

            card.innerHTML = headerHtml + detailsHtml;
            container.appendChild(card);
        });
                container.querySelectorAll('details.action-dropdown').forEach(d => {
            const card = d.closest('.card-personaggio');
            const nome = card?.dataset?.nome;
            const summary = d.querySelector('summary')?.textContent?.trim();
            if (nome && summary && openDetailsKeys.has(`${nome}::${summary}`)) {
                d.open = true;
            }
        });
        if (typeof window.renderCimitero === 'function') window.renderCimitero();
        autoSaveParty();
    } finally {
        window._isUpdatingUI = false;
    }
}

window.aggiornaInterfaccia = aggiornaInterfaccia;

window.apriIntrattieniModal = function(idx) {
    const leader = party[idx];
    if (!leader || !leader.hasPerk('Artista')) return;
    const candidati = party.filter((p, i) => i !== idx && !p.inSpedizione && !p.azioneCorrente);
    if (candidati.length === 0) { alert('Nessuno è libero per essere intrattenuto ora.'); return; }

    // Il leader inizia subito la sua parte
    leader.azioneCorrente = {
        tipo: 'intrattieni',
        oreTotali: 2,
        oreRimanenti: 2
    };
    salvaPersonaggioCloud(leader);

    candidati.forEach(dest => window.inviaProposta(leader.id, dest.id, 'intrattieni', {}));
    mostraNotificaInAlto(`${leader.nome} vuole distrarre il gruppo da questo mondo crudele...`, 'info');
    aggiornaInterfaccia();
};

window.apriPreghieraFedele = function(idx) {
    const p = party[idx];
    if (!p || !(window.hasPerk && window.hasPerk(p, 'Fedele'))) return;
    if (p.azioneCorrente) { alert(`${p.nome} sta già facendo altro.`); return; }
    const info = p.getCaricheInfo('Fedele_Preghiera', 3);
    if (info.residue <= 0) { alert(`${p.nome} ha già pregato 3 volte oggi.`); return; }
    if (!p.usaCarica('Fedele_Preghiera', 3)) return;

    p.azioneCorrente = {
        tipo: 'preghiera_fedele',
        oreTotali: 1,
        oreRimanenti: 1
    };
    salvaPersonaggioCloud(p);
    mostraNotificaInAlto(`${p.nome} inizia a pregare (1h). Preghiere rimaste oggi: ${info.residue - 1}/3.`, 'info');
    aggiornaInterfaccia();
};

export async function entraInGioco() {
    const user = getCurrentUser();
    if (!user) { alert('Devi accedere prima.'); return; }
    
    try {
        // Chiedi al giocatore in quale campo base vuole entrare
        const campoScelto = await window.chiediCampoBase();
        if (!campoScelto) return; // L'utente ha chiuso il modal o annullato

        // Imposta il campo base selezionato a livello globale
        if (typeof window.setCampoBaseCorrente === 'function') {
            window.setCampoBaseCorrente({ id: campoScelto.id, nome: campoScelto.nome });
        }
        
        const campoId = campoScelto.id;
        
        // Recupera i personaggi per quel campo
        const response = await fetch(apiUrl(`/api/party?campoBaseId=${campoId}`), { headers: buildAuthHeaders() });
        const data = await response.json();
        const partyData = data.party || [];
        party.length = 0;
        
        // Carica i personaggi
        const filtered = partyData;
        filtered.forEach(pData => {
            const stats = (pData.data && typeof pData.data === 'object') ? pData.data : pData;
            const p = Object.assign(new Personaggio(stats.nome || pData.nome, stats.giornoInizio || 0), stats);
            p.id = pData.id;
            p.user_id = pData.user_id;
            p.ownerUsername = pData.owner_username || null;
            party.push(p);
        });
    } catch (e) {
        console.warn('Errore caricamento personaggi:', e);
    }
    
    await showGameScreen(isGuestUser() ? 'Ospite' : 'Giocatore');
    
    // Assicurati che il nome del campo in alto venga aggiornato
    if (typeof window.aggiornaDisplayCampoBase === 'function') {
        window.aggiornaDisplayCampoBase();
    }
}

// --- LOGICA DELLE AZIONI (Thread e Code) ---
function toggleSpedizione(idx) {
    party[idx].inSpedizione = !party[idx].inSpedizione;
    aggiornaInterfaccia();
}

function getCurrentActionText(p) {
    if (p.inSpedizione) return '🚚 In spedizione';
    if (p.azioneCorrente) {
        const subject = p.azioneCorrente.subject ? ` ${p.azioneCorrente.subject}` : '';
        return `🔨 ${p.azioneCorrente.tipo.toUpperCase()}${subject} (${p.azioneCorrente.oreRimanenti}h)`;
    }
    return 'In attesa';
}

function hasNaturaSupport(p) {
    return p.hasCompetenza && p.hasCompetenza('Natura');
}

function renderAiutoModal() {
    const content = document.getElementById('aiuto-content');
    if (!content) return;

    let html = `<div style="margin-bottom:14px; color:#ddd; font-size:0.9rem;">
        <p>Seleziona un personaggio disponibile e scegli che tipo di aiuto può offrire.</p>
        <p>Studiare: serve competenza nella materia studiata.</p>
        <p>Curare: serve almeno Medicina Livello 1.</p>
        <p>Alchimia: serve competenza in Natura.</p>
    </div>`;

    html += '<div style="display:grid; gap:10px;">';
    party.forEach((p, idx) => {
        const canHelpStudy = p.azioneCorrente && p.azioneCorrente.tipo === 'studio-libro' && p.hasCompetenza && p.hasCompetenza(p.azioneCorrente.subject);
        const hasStudyCandidate = party.some(target => target.azioneCorrente && target.azioneCorrente.tipo === 'studio-libro');
        const canHelpMedicine = p.livelloMedicina >= 1;
        const canHelpAlchemy = hasNaturaSupport(p);
        html += `<div style="background:#111; padding:12px; border:1px solid #333; border-radius:6px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                <strong>${p.nome}</strong>
                <span style="font-size:0.85em; color:#aaa;">${getCurrentActionText(p)}</span>
            </div>
            <div style="font-size:0.85em; color:#ccc; margin-bottom:10px;">
                ${canHelpStudy ? 'Può assistere uno studente nella materia corrente.' : 'Assist. studio: ' + (hasStudyCandidate ? 'richiede la materia giusta' : 'nessuna azione di studio attiva')}<br>
                ${canHelpMedicine ? 'Può aiutare in un intervento medico.' : 'Non può assistere in medicina'}<br>
                ${canHelpAlchemy ? 'Può assistere in Alchimia.' : 'Non può assistere in alchimia'}
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button class="btn-big" style="flex:1;" onclick="selezionaAssistente(${idx}, 'studio')" ${hasStudyCandidate ? '' : 'disabled'}>Assisti Studio</button>
                <button class="btn-big" style="flex:1;" onclick="selezionaAssistente(${idx}, 'medicina')" ${canHelpMedicine ? '' : 'disabled'}>Assisti Medicina</button>
                <button class="btn-big" style="flex:1;" onclick="selezionaAssistente(${idx}, 'alchimia')" ${canHelpAlchemy ? '' : 'disabled'}>Assisti Alchimia</button>
            </div>
        </div>`;
    });
    html += '</div>';
    content.innerHTML = html;
}
window.rimuoviCadaverePersonaggio = function(idx) {
    const p = party[idx];
    if (!p || magazzino.cadaveriUmani <= 0) return;
    magazzino.cadaveriUmani -= 1;
    window.updateMagazzinoFields({ cadaveriUmani: magazzino.cadaveriUmani });
    if (hasPerk(p, 'Becchino')) {
        window.avviaCerimoniaBecchino(p);
    } else {
        const r = p.subisciFollia('cadavere');
        mostraNotificaInAlto(`${p.nome} si è sbarazzato di un cadavere: Follia +${r.punti}.`, 'avviso');
        salvaPersonaggioCloud(p);
    }
    aggiornaInterfaccia();
};

window.inserisciBatterieStazione = function(idx, chiave, quantita) {
    const p = party[idx];
    if (!p || !magazzino.stazioneRicarica) return;
    const disponibiliBase = magazzino.batterie || 0;
    const disponibiliPers = p.inventario?.batterie || 0;
    const spazioLibero = 30 - (magazzino.stazioneRicarica.batterie || 0);
    if (spazioLibero <= 0) return alert('La stazione è già piena (30/30).');
    const qta = parseInt(prompt(`Quante batterie vuoi inserire? (Base: ${disponibiliBase}, Tue: ${disponibiliPers}, spazio libero: ${spazioLibero})`, '1'));
    if (isNaN(qta) || qta <= 0) return;
    let daBase = Math.min(qta, disponibiliBase);
    let daPersonale = Math.min(qta - daBase, disponibiliPers);
    if (daBase + daPersonale < qta) return alert('Non hai abbastanza batterie.');
    if (daBase + daPersonale > spazioLibero) return alert('Non c\'è abbastanza spazio nella stazione.');
    magazzino.batterie -= daBase;
    p.inventario.batterie -= daPersonale;
    magazzino.stazioneRicarica.batterie += (daBase + daPersonale);
    window.updateMagazzinoFields({ batterie: magazzino.batterie, stazioneRicarica: magazzino.stazioneRicarica });
    salvaPersonaggioCloud(p);
    mostraNotificaInAlto(`Inserite ${daBase + daPersonale} batterie nella stazione (${magazzino.stazioneRicarica.batterie}/30).`, 'successo');
    aggiornaInterfaccia();
};

window.apriRicaricaRobot = function(idx) {
    const p = party[idx];
    if (!p || !p.isRobot || !magazzino.stazioneRicarica) return;
    if (magazzino.stazioneRicarica.robotIdOccupante && magazzino.stazioneRicarica.robotIdOccupante !== p.id) {
        return alert('La piattaforma è già occupata da un altro robot.');
    }
    const disponibili = magazzino.stazioneRicarica.batterie || 0;
    if (disponibili < 5) return alert('Servono almeno 5 batterie nella stazione per un\'ora di ricarica.');
    const oreMax = Math.floor(disponibili / 5);
    const oreStr = prompt(`Per quante ore vuoi ricaricarti? (max ${oreMax}, consuma 5 batterie/ora, recupera 5h di batteria/ora)`, '1');
    const ore = parseInt(oreStr);
    if (isNaN(ore) || ore <= 0 || ore > oreMax) return;

    magazzino.stazioneRicarica.batterie -= ore * 5;
    magazzino.stazioneRicarica.robotIdOccupante = p.id;
    window.updateMagazzinoFields({ stazioneRicarica: magazzino.stazioneRicarica });

    p.azioneCorrente = {
        tipo: 'ricarica_robot',
        oreTotali: ore,
        oreRimanenti: ore
    };
    salvaPersonaggioCloud(p);
    mostraNotificaInAlto(`${p.nome} sale sulla piattaforma di ricarica per ${ore}h. Non può fare altre azioni nel frattempo.`, 'info');
    aggiornaInterfaccia();
};

function assorbiMagia(idx) {
    const p = party[idx];
    if (!p || !p.isRobot) return;

    p.initInventarioBase();
    const candidati = [
        ...(p.inventario.oggettiMagiciPersonali || []).map(i => ({ ...i, luogo: 'personale' })),
        ...((magazzino.oggettiMagiciIstanze || [])).map(i => ({ ...i, luogo: 'base' }))
    ].filter(d => personaggioConosceLingua(p, d.lingua) || (d.traduzioni || []).some(l => personaggioConosceLingua(p, l)));

    if (candidati.length > 0) {
        let scelta = candidati[0];
        if (candidati.length > 1) {
            const lista = candidati.map((c, i) => {
                const def = window.getOggettoMagicoDef(c.defId);
                return `${i}) ${def?.nome || c.defId} (${c.cariche}/${c.caricheMax} cariche, ${c.luogo})`;
            }).join('\n');
            const idxScelta = parseInt(prompt(`Cosa vuoi far assorbire a ${p.nome}?\n${lista}`, '0'));
            scelta = candidati[idxScelta] || candidati[0];
        } else if (!confirm(`Assorbire "${window.getOggettoMagicoDef(scelta.defId)?.nome}" (${scelta.cariche}/${scelta.caricheMax} cariche)?`)) {
            return;
        }
        const guadagno = window.assorbiOggettoMagicoRobot(p, scelta.uid);
        alert(`${p.nome} ha assorbito l'oggetto e guadagnato ${guadagno} ore di batteria.`);
        salvaPersonaggioCloud(p);
        aggiornaInterfaccia();
        return;
    }

    // Fallback legacy: nessuna istanza concreta, usa i vecchi contatori generici
    const stock = magazzino.oggettiMagici || {};
    const opzioni = [
        { key: 'comuni', label: 'Comune', rarity: 'comune' },
        { key: 'nonComuni', label: 'Non Comune', rarity: 'non_comune' },
        { key: 'rari', label: 'Raro', rarity: 'raro' },
        { key: 'superRari', label: 'Super Raro', rarity: 'super_raro' }
    ].filter(opt => (stock[opt.key] || 0) > 0);

    if (!opzioni.length) {
        alert('Nessun oggetto magico disponibile da assorbire.');
        return;
    }
    const promptText = `Scegli cosa assorbire per ${p.nome}:\n${opzioni.map(opt => `${opt.label} (${stock[opt.key] || 0})`).join('\n')}`;
    const scelta = prompt(promptText, opzioni[0].label);
    const sceltaValida = opzioni.find(opt => opt.label.toLowerCase() === (scelta || '').toLowerCase() || opt.rarity.toLowerCase() === (scelta || '').toLowerCase());
    if (!sceltaValida) { alert('Scelta non valida.'); return; }
    stock[sceltaValida.key] = Math.max(0, (stock[sceltaValida.key] || 0) - 1);
    const guadagno = p.absorbMagicItem(sceltaValida.rarity);
    alert(`${p.nome} ha assorbito ${sceltaValida.label.toLowerCase()} e ha guadagnato ${guadagno} ore di batteria.`);
    aggiornaInterfaccia();
}

window.mostraInvitoEsplorazione = function(invito, personaggio) {
    const secondi = Math.max(0, Math.round((new Date(invito.scade_il).getTime() - Date.now()) / 1000));
    const accetta = confirm(`${personaggio.nome} vuole esplorare con te, accetti?\nHai circa ${secondi} secondi per rispondere.`);
    fetch(apiUrl(`/api/inviti/${invito.id}/rispondi`), {
        method: 'POST',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ risposta: accetta ? 'accetta' : 'rifiuta' })
    }).catch(e => console.warn('Errore risposta invito:', e));
};

function apriDinamoModal(idx) {
    const p = party[idx];
    if (!puoIniziareAzione(p, 'allenamento')) return;
    const oreInput = prompt(`Per quante ore vuoi generare energia con la Dinamo?`, '1');
    const ore = parseInt(oreInput);
    if (isNaN(ore) || ore <= 0) return;
    scheduleDinamo(idx, ore);
}

function scheduleDinamo(idx, ore) {
    const p = party[idx];
    const nuovaAzione = {
        tipo: 'dinamo',
        oreTotali: ore,
        oreRimanenti: ore
    };
    if (p.azioneCorrente) {
        if (confirm(`${p.nome} sta già facendo un'altra azione. Metterla in coda?`)) {
            p.codaAzioni.push(nuovaAzione);
        }
    } else {
        p.azioneCorrente = nuovaAzione;
    }
    salvaPersonaggio(p);
    aggiornaInterfaccia();
}

function completeDinamo(p, ore) {
    let totBatterie = 0;
    for (let i = 0; i < ore; i++) {
        totBatterie += rollDice(1, 4);
    }
    p.initInventarioBase();
    p.inventario.batterie = (p.inventario.batterie || 0) + totBatterie;
    const staminaDaConsumare = Math.ceil(ore / 2);
    p.consumaStamina(staminaDaConsumare);
    alert(`${p.nome} ha generato ${totBatterie} batterie con la Dinamo in ${ore} ore!`);
    salvaPersonaggioCloud(p);
    aggiornaInterfaccia();
}

window.apriDinamoModal = apriDinamoModal;
window.scheduleDinamo = scheduleDinamo;

window.apriMusicistaModal = function(idx) {
    const leader = party[idx];
    if (!leader || !leader.hasPerk('Musicista')) return;
    leader.initInventarioBase();
    const disponibiliBase = (magazzino.oggettiMagici && magazzino.oggettiMagici.comuni) || 0;
    const disponibiliPersonali = (leader.inventario.oggettiMagici && leader.inventario.oggettiMagici.comuni) || 0;
    if (disponibiliBase + disponibiliPersonali <= 0) {
        alert('Serve un oggetto comune da consumare per suonare.');
        return;
    }
    let fonte = 'base';
    if (disponibiliBase > 0 && disponibiliPersonali > 0) {
        fonte = prompt('Da dove consumare l\'oggetto comune? "base" o "personale"', 'base');
    } else if (disponibiliPersonali > 0) {
        fonte = 'personale';
    }
    if (fonte === 'personale') leader.inventario.oggettiMagici.comuni--;
    else {
        magazzino.oggettiMagici.comuni--;
        window.updateMagazzinoFields({ oggettiMagici: magazzino.oggettiMagici });
    }

    const candidati = party.filter((p, i) => i !== idx && !p.inSpedizione && !p.azioneCorrente);
    if (candidati.length === 0) alert('Nessuno è libero per ascoltare la musica ora.');

    leader.azioneCorrente = {
        tipo: 'musicista',
        oreTotali: 1,
        oreRimanenti: 1
    };
    salvaPersonaggioCloud(leader);

    candidati.forEach(dest => window.inviaProposta(leader.id, dest.id, 'musicista', {}));
    mostraNotificaInAlto(`${leader.nome} inizia a suonare per il gruppo...`, 'info');
    aggiornaInterfaccia();
};

function allenamento(idx) {
    const modal = document.getElementById('modal-allenamento');
    const content = document.getElementById('allenamento-content');
    const p = party[idx];
    if (!puoIniziareAzione(p, 'allenamento')) return;

    const haDinamo = magazzino.congegniFissi && magazzino.congegniFissi.some(c => c.nome === 'Dinamo');
    if (haDinamo) {
        const scelta = prompt(`${p.nome}: vuoi allenarti su un'arma o generare energia con la Dinamo?\nScrivi "arma" o "dinamo"`, 'arma');
        if (scelta && scelta.trim().toLowerCase() === 'dinamo') {
            apriDinamoModal(idx);
            return;
        }
    }

    const categorie = ['Archi', 'Balestre', 'Armi con l\'asta', 'Lame leggere', 'Armi da fuoco', 'Rampini e fruste', 'Mazze e armi contundenti'];
    const giornoAttuale = Math.floor(oreTotali / 24);
    const oraAttuale = Math.floor(oreTotali % 24);
    const gratuite = p.calcolaOreRiposoGratuite(giornoAttuale);
    const rimanenti = Math.max(0, gratuite - p.oreRiposo);
    
    let html = `<div style="margin-bottom:12px; color:#ddd;">
    <p><strong>${p.nome}</strong></p>
    <p>Ore riposo gratuite oggi: <span style="color:#2ecc71">${rimanenti}/${gratuite}</span></p>
    ${p.isRobot
        ? `<p>🔋 Batteria Arcana: ${Number(p.batteryHours || 0).toFixed(1)}h / ${Number(p.batteryHoursMax || 0).toFixed(0)}h</p>`
        : `<p>Stamina attuale: ${p.staminaAttuale}/${p.staminaMax}</p>`}
</div>
    <p style="font-weight:bold; color:#f1c40f; margin-bottom:10px;">Seleziona categoria arma e ore da programmare:</p>
    <div style="display:grid; gap:10px;">`;
    
    categorie.forEach(cat => {
        const pca = p.pca[cat] || 0;
        html += `<div style="background:#222; padding:10px; border:1px solid #333; border-radius:4px;">
            <div style="margin-bottom:8px;"><strong>${cat}</strong> - PCA: ${pca.toFixed(1)}</div>
            <div style="display:flex; gap:4px; align-items:center; margin-bottom:4px;">
                <input type="number" id="ore-${cat}" min="1" value="1" style="width:60px; padding:4px;">
                <button class="btn-big" style="flex:1;" onclick="scheduleAllenamento(${idx}, '${cat}')">Programma</button>
            </div>
        </div>`;
    });
    
    html += `</div>`;
    content.innerHTML = html;
    modal.style.display = 'block';
}

window.usaRecuperoAsmaticoPersonaggio = function(idx) {
    const p = party[idx];
    if (!p) return;
    p.usaRecuperoAsmatico();
};

window.riprendiArmaCaduta = function(idx) {
    const p = party[idx];
    if (!p) return;
    if (!p.armaCaduta) {
        alert(`${p.nome} non ha un'arma caduta a terra.`);
        return;
    }
    if (!p.riprendiArmaCaduta()) {
        alert(`${p.nome} non riesce a riprendere l'arma caduta.`);
        return;
    }
    mostraNotificaInAlto(`${p.nome} riprende "${p.armaEquipaggiata}".`, 'successo');
    if (typeof aggiornaInterfaccia === 'function') aggiornaInterfaccia();
};

function scheduleAllenamento(idx, categoria) {
    const p = party[idx];
    if (!puoIniziareAzione(p, 'allenamento')) return;
    const oraElement = document.getElementById(`ore-${categoria}`);
    if (!oraElement) return;
    const ore = parseInt(oraElement.value);
    if (isNaN(ore) || ore <= 0) { alert('Inserisci un numero valido di ore.'); return; }

    const nuovaAzione = {
        tipo: 'allenamento',
        categoria: categoria,
        oreTotali: ore,
        oreRimanenti: ore
    };

    if (p.azioneCorrente) {
        if (confirm(`${p.nome} sta già facendo un'altra azione. Vuoi metterlo in coda?`)) {
            p.codaAzioni.push(nuovaAzione);
        }
    } else {
        p.azioneCorrente = nuovaAzione;
    }
    // Salva subito
    salvaPersonaggio(p);
    aggiornaInterfaccia();
}

function completeAllenamento(p, categoria, ore) {
    const giornoAttuale = Math.floor(oreTotali / 24);
    const result = p.addestraArma(categoria, ore, giornoAttuale);
    alert(`${p.nome} ha completato l'allenamento di ${ore} ore su ${categoria}!\n\nOre gratuite usate: ${result.oreGratuite}\nOre a pagamento: ${result.oreAGagoPagato}\nStamina consumata: ${result.staminaUsata}\nPCA guadagnato: +${result.pcaGuadagnato}`);
    aggiornaInterfaccia();
}

function registraAttaccoModal(idx) {
    const modal = document.getElementById('modal-regista-attacco');
    const content = document.getElementById('regista-attacco-content');
    const p = party[idx];
    
    const categorie = ['Archi', 'Balestre', 'Armi con l\'asta', 'Lame leggere', 'Armi da fuoco', 'Rampini e fruste', 'Mazze e armi contundenti'];
    
    let html = `<div style="margin-bottom:12px; color:#ddd;">
        <p><strong>${p.nome}</strong></p>
        <p style="font-size:0.9rem; color:#aaa;">Registra i tuoi colpi per guadagnare PCA!</p>
    </div>
    <p style="font-weight:bold; color:#f1c40f; margin-bottom:10px;">Seleziona arma e risultato:</p>
    <div style="display:grid; gap:10px;">`;
    
    categorie.forEach(cat => {
        const pca = p.pca[cat] || 0;
        html += `<div style="background:#222; padding:10px; border:1px solid #333; border-radius:4px;">
            <div style="margin-bottom:8px;"><strong>${cat}</strong> - PCA: ${pca.toFixed(1)}</div>
            <div style="display:flex; gap:4px; flex-wrap:wrap;">
                <button class="btn-big" style="flex:1; min-width:80px; background:#2ecc71;" onclick="registraColpo(${idx}, '${cat.replace(/'/g, "\\'")}', 'success')">✓ Colpo (+1)</button>
                <button class="btn-big" style="flex:1; min-width:80px; background:#f39c12;" onclick="registraColpo(${idx}, '${cat.replace(/'/g, "\\'")}', 'critical')">⚡ Critico (+2)</button>
                <button class="btn-big" style="flex:1; min-width:80px; background:#e74c3c;" onclick="registraColpo(${idx}, '${cat.replace(/'/g, "\\'")}', 'fail')">✗ Mancato (+0.5)</button>
            </div>
        </div>`;
    });
    
    html += `</div>`;
    content.innerHTML = html;
    modal.style.display = 'block';
}

async function registraColpo(idx, categoria, risultato) {
    const p = party[idx];

    // 1. Tenta di consumare la munizione (categoria funge da tipoArma)
    const colpoSparato = await consumaMunizioneAttacco(p, categoria);
    if (!colpoSparato) {
        return;
    }
    p.registraColpoCombattimento(categoria, risultato);

    const labels = { success: 'Colpo riuscito', critical: 'Colpo critico', fail: 'Colpo fallito' };
    const gains = { success: 1, critical: 2, fail: 0.5 };

    alert(`${p.nome} ha registrato un ${labels[risultato]} con ${categoria}!\n+${gains[risultato]} PCA`);

    // 4. Aggiorna l'interfaccia
    if (typeof registraAttaccoModal === 'function') registraAttaccoModal(idx); // Refresh
    if (typeof aggiornaInterfaccia === 'function') aggiornaInterfaccia();
}

function visualizzaPerk(idx) {
    const modal = document.getElementById('modal-perk-viewer');
    const content = document.getElementById('perk-viewer-content');
    const p = party[idx];
    const allSkills = Object.keys(SKILL_SYSTEM.semantics);
    const competenzeEffettive = allSkills.filter(s => p.getSkillRating && p.getSkillRating(s) === 1);
    const maestrieEffettive = allSkills.filter(s => p.getSkillRating && p.getSkillRating(s) === 2);

    let html = `<div style="margin-bottom:12px; color:#ddd;">
        <p><strong>Competenze e Tratti di ${p.nome}</strong></p>
    </div>`;
    
    // 1. Box Competenze (Solo livello 1)
    if (competenzeEffettive.length > 0) {
        html += `<div style="margin-bottom:14px; background:#1a1a1a; padding:10px; border:1px solid #333; border-radius:6px;">
            <p style="color:#f1c40f; font-weight:bold; margin-bottom:8px;">COMPETENZE AGGIUNTIVE (${competenzeEffettive.length})</p>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                ${competenzeEffettive.map(c => `<span style="background:#111; color:#2ecc71; padding:4px 8px; border:1px solid #2ecc71; border-radius:4px; font-size:0.85rem;">✓ ${c}</span>`).join('')}
            </div>
        </div>`;
    }
    
    // 2. Box Maestrie Dinamiche (Livello 2 con descrizione dei poteri sbloccati)
    if (maestrieEffettive.length > 0) {
        html += `<div style="margin-bottom:14px; background:#1a1a1a; padding:10px; border:1px solid #333; border-radius:6px;">
            <p style="color:#ff9800; font-weight:bold; margin-bottom:8px;">MAESTRIE SBLOCCATE (${maestrieEffettive.length})</p>`;
        maestrieEffettive.forEach(m => {
            const descrizioneTratto = SKILL_SYSTEM.masteryDescriptions[m] || "Nessun effetto speciale registrato.";
            html += `<div style="background:#111; padding:6px; margin-bottom:6px; border-left:3px solid #ff9800; border-radius:3px; text-align:left;">
                <div style="color:#ff9800; font-weight:bold; margin-bottom:2px;">⭐ ${m} (Livello 2)</div>
                <div style="color:#ccc; font-size:0.9rem;">${descrizioneTratto}</div>
            </div>`;
        });
        html += `</div>`;
    } else {
        html += `<div style="margin-bottom:14px; background:#1a1a1a; padding:10px; border:1px solid #333; border-radius:6px;">
            <p style="color:#ff9800; font-weight:bold; margin-bottom:8px;">MAESTRIE SBLOCCATE</p>
            <p style="color:#888; font-size:0.85rem; margin:0;">Nessuna maestria di livello 2 sbloccata.</p>
        </div>`;
    }
    
    // 3. Gestione Perk di Medicina ed Altri Perk
    if (p.perks && p.perks.length > 0) {
        const medicinePerks = p.perks.filter(perk => {
            if (typeof perk === 'string') return false;
            return perk && perk.nome && perk.nome.toLowerCase().includes('medicina');
        });
        
        if (medicinePerks.length > 0) {
            html += `<div style="margin-bottom:14px; background:#1a1a1a; padding:10px; border:1px solid #333; border-radius:6px;">
                <p style="color:#f1c40f; font-weight:bold; margin-bottom:8px;">MEDICINA ACQUISITA (${medicinePerks.length})</p>`;
            medicinePerks.forEach(perk => {
                html += `<div style="background:#111; padding:6px; margin-bottom:6px; border-left:3px solid #16a085; border-radius:3px; text-align:left;">
                    <div style="color:#16a085; font-weight:bold; margin-bottom:2px;">${perk.nome}</div>
                    <div style="color:#aaa; font-size:0.9rem;">${perk.desc}</div>
                    <div style="color:#888; font-size:0.85rem; margin-top:2px;"><em>Costo: ${perk.costo}</em></div>
                </div>`;
            });
            html += `</div>`;
        }
        
        const otherPerks = p.perks.filter(perk => {
            if (typeof perk === 'string') return true;
            return !perk || !perk.nome || !perk.nome.toLowerCase().includes('medicina');
        });
        
        if (otherPerks.length > 0) {
            html += `<div style="margin-bottom:14px; background:#1a1a1a; padding:10px; border:1px solid #333; border-radius:6px;">
                <p style="color:#f1c40f; font-weight:bold; margin-bottom:8px;">PERK ATTIVI (${otherPerks.length})</p>`;
            otherPerks.forEach(perk => {
                if (typeof perk !== 'string') {
                    html += `<div style="background:#111; padding:6px; margin-bottom:6px; border-left:3px solid #3498db; border-radius:3px; text-align:left;">
                        <div style="color:#3498db; font-weight:bold; margin-bottom:2px;">${perk.nome}</div>
                        <div style="color:#aaa; font-size:0.9rem;">${perk.desc}</div>
                        <div style="color:#888; font-size:0.85rem; margin-top:2px;"><em>Costo: ${perk.costo}</em></div>
                    </div>`;
                }
            });
            html += `</div>`;
        }
    } else {
        html += `<div style="margin-bottom:14px; background:#1a1a1a; padding:10px; border:1px solid #333; border-radius:6px;">
            <p style="color:#f1c40f; font-weight:bold; margin-bottom:8px;">PERK</p>
            <p style="color:#aaa;">Nessun perk acquisito.</p>
        </div>`;
    }

    // 4. Tabella Armi
    html += `<div style="margin-bottom:14px; background:#1a1a1a; padding:10px; border:1px solid #333; border-radius:6px;">
        <div style="color:#f1c40f; font-weight:bold; margin-bottom:8px;">ARMATURE E ARMI</div>
        <div style="color:#aaa; font-size:0.9rem; margin-bottom:8px;">Ogni arma ha livello e descrizione. Per salire al livello successivo serve aver già ottenuto il livello precedente.</div>`;
    TABELLA_ARMI.forEach(arma => {
        const livello = p.armiLivello ? (p.armiLivello[arma.nome] || 0) : 0;
        html += `<div style="background:#111; padding:8px; margin-bottom:6px; border-left:3px solid #9b59b6; border-radius:3px; text-align:left;">
            <div style="color:#9b59b6; font-weight:bold;">${arma.nome} - Livello ${livello}</div>
            <div style="color:#ccc; font-size:0.9rem;">${arma.descrizione}</div>
        </div>`;
    });
    html += `</div>`;

    // 5. Tabella Trattamenti Medicina
    html += `<div style="margin-bottom:14px; background:#1a1a1a; padding:10px; border:1px solid #333; border-radius:6px;">
        <div style="color:#f1c40f; font-weight:bold; margin-bottom:8px;">MEDICINA</div>
        <div style="color:#aaa; font-size:0.9rem; margin-bottom:8px;">La tabella Medicina mostra i progressi di trattamento curativo.</div>`;
      MEDICINA_LIVELLI.filter(entry => entry.livello <= (p.livelloMedicina || 0)).forEach(entry => {
        html += `<div style="background:#111; padding:8px; margin-bottom:6px; border-left:3px solid #16a085; border-radius:3px; text-align:left;">
            <div style="color:#16a085; font-weight:bold;">Livello ${entry.livello}</div>
            <div style="color:#ccc; font-size:0.9rem;">${entry.effetto}</div>
        </div>`;
    });
    html += `</div>`;

    content.innerHTML = html;
    modal.style.display = 'block';
}