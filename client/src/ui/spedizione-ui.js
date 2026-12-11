// spedizione-ui.js
import { magazzino, setMagazzino } from '../state.js';
import { apiUrl, buildAuthHeaders, salvaPersonaggioCloud } from '../logic/logic.js';
import { puoIniziareAzione } from "./cibo_e_acqua-ui.js";
import { segnaVittoria, applyCucinaMaestriaBuffSeAttivo, renderSchedaSpedizioneRidotta, renderSchedaCombattimentoMaster } from '../ui/combattimento-ui.js';
import { mostraNotificaInAlto } from '../ui/ui.js';


function chiudiSpedizione() {
    const panel = document.getElementById('side-spedizione');
    const overlay = document.getElementById('overlay');
    if (panel) panel.classList.remove('open');
    if (overlay) overlay.style.display = 'none';
}

function spedisciPersonaggio(idx) {
    const p = party[idx];
    p.inSpedizione = true;
    applyCucinaMaestriaBuffSeAttivo(p);
    salvaPersonaggioCloud(p);
    if (typeof window.aggiornaInterfaccia === 'function') window.aggiornaInterfaccia();
    openSpedizioneModal();
}

window.eseguiScambioDai = function(fromId, toId, itemId) {
    let pgFrom = getCharacter(fromId);
    let pgTo = getCharacter(toId);

    // Entrambi devono esistere e trovarsi nello stesso stato (base o spedizione)
    if (pgFrom && pgTo && pgFrom.stato === pgTo.stato) {
        let itemIndex = pgFrom.inventario.findIndex(i => i.id === itemId);
        if (itemIndex !== -1) {
            let [item] = pgFrom.inventario.splice(itemIndex, 1);
            pgTo.inventario.push(item);
            saveAndRefresh(pgFrom);
            saveAndRefresh(pgTo);
        }
    } else {
        alert("Scambio non valido: i personaggi devono trovarsi entrambi in base o in spedizione.");
    }
};

window.lasciaIndietro = function(pgId, itemId) {
    let pg = getCharacter(pgId);
    pg.inventario = pg.inventario.filter(i => i.id !== itemId);
    saveAndRefresh(pg);
};

function mandaTuttiInSpedizione() {
    const user = getCurrentUser();
    if (!user) return;
    party.forEach(p => {
        if (user.role === 'master' || p.user_id === user.id) {
            p.inSpedizione = true;
            applyCucinaMaestriaBuffSeAttivo(p);
        }
    });
    if (typeof window.aggiornaInterfaccia === 'function') window.aggiornaInterfaccia();
    openSpedizioneModal();
}

function openSpedizioneModal() {
    renderSpedizioneModal();
    const panel = document.getElementById('side-spedizione');
    const overlay = document.getElementById('overlay');
    if (panel) {
        panel.classList.add('open');
        overlay.style.display = 'block';
    }
}

function ritiraTutti() {
    const user = getCurrentUser(); // Aggiunto per il controllo permessi
    party.forEach(p => {
        p.inSpedizione = false;
        if (p.finoAllUltimoActive) {
            if (Math.random() < 0.6) {
                if (typeof p.worsenWoundDueToTime === 'function') p.worsenWoundDueToTime();
                if (typeof window.mostraNotificaInAlto === 'function') {
                    window.mostraNotificaInAlto(`${p.nome}: Penalità per Fino all'ultimo, la ferita peggiora.`, 'pericolo');
                }
            }
            p.finoAllUltimoActive = false;
        }
        p.puntiFortuna = p.puntiFortunaMax;
        p.puntiFortunaTemp = 0;

        // Salvataggio condizionato ai permessi
        if (user && (user.role === 'master' || p.user_id === user.id)) {
            salvaPersonaggioCloud(p); 
        }
    });
    chiudiSpedizione();
    if (typeof window.aggiornaInterfaccia === 'function') window.aggiornaInterfaccia();
}

function ritiraPersonaggio(idx) {
    const p = party[idx];
    p.inSpedizione = false;
    if (p.finoAllUltimoActive) {
        if (Math.random() < 0.4) {
            if (typeof p.worsenWoundDueToTime === 'function') p.worsenWoundDueToTime();
            if (typeof window.mostraNotificaInAlto === 'function') {
                window.mostraNotificaInAlto(`${p.nome}: Penalità per Fino all'ultimo, la ferita peggiora.`, 'pericolo');
            }
        }
        p.finoAllUltimoActive = false;
    }
    p.puntiFortuna = p.puntiFortunaMax;
    p.puntiFortunaTemp = 0;
    salvaPersonaggioCloud(p); // Salva sul server
    renderSpedizioneModal();
    if (typeof window.aggiornaInterfaccia === 'function') window.aggiornaInterfaccia();
}

function lootIngranaggi(tiro) {
    if (tiro <= 1) return 0;
    if (tiro <= 7) return rollDice(1, 4) + 1;
    if (tiro <= 13) return rollDice(1, 6) + 2;
    if (tiro <= 17) return rollDice(2, 6) + 4;
    if (tiro <= 19) return rollDice(2, 8) + 8;
    return rollDice(2, 10) + 16;
}
window.lootIngranaggi = lootIngranaggi;

// client/src/ui/spedizione-ui.js – renderSpedizioneModal (estratto modificato)

async function renderSpedizioneModal() {
    const container = document.getElementById('spedizione-content');
    if (!container) return;

    const personaggiInSpedizione = party.filter(p => p.inSpedizione === true);
    const user = getCurrentUser();
    const isMaster = user && user.role === 'master';

    if (personaggiInSpedizione.length === 0) {
        container.innerHTML = `<p style="color:#aaa; text-align:center;">Nessun personaggio in spedizione.</p>`;
        return;
    }

    let toggleHtml = '';
    if (isMaster) {
        toggleHtml = `<div style="margin-bottom:12px; text-align:center;">
            <button class="btn-big" style="background:${window.combattimentoAttivo ? '#c0392b' : '#27ae60'};" onclick="toggleCombattimento()">
                ${window.combattimentoAttivo ? '🏳️ TERMINA COMBATTIMENTO' : '⚔️ INIZIA COMBATTIMENTO'}
            </button>
        </div>`;
    }

    const cardsHtml = personaggiInSpedizione.map(p => {
        const idx = party.indexOf(p);
        if (isMaster && window.combattimentoAttivo) return renderSchedaCombattimentoMaster(p, idx);
        return renderSchedaSpedizioneRidotta(p, idx);
    }).join('');

    container.innerHTML = toggleHtml + cardsHtml;
}
window.renderSpedizioneModal = renderSpedizioneModal;

function generaPergamenaDaRarita(rarita) {
    const livelloMap = { non_comune: 1, raro: 2, super_raro: 3 };
    const livello = livelloMap[rarita];
    if (livello === undefined) return null;
    const id = `perg-${Date.now()}-${Math.floor(Math.random() * 99999)}`;
    const vuota = Math.random() < 0.45;
    if (vuota) {
        return { id, tipo: 'vuota', maxLivello: livello, spellNome: null };
    }
    const candidati = (window.getSpellDatabaseFlat ? window.getSpellDatabaseFlat() : []).filter(sp => sp.livello === livello);
    if (!candidati.length) return { id, tipo: 'vuota', maxLivello: livello, spellNome: null };
    const spell = candidati[Math.floor(Math.random() * candidati.length)];
    return { id, tipo: 'scritta', livello, spellNome: spell.nome };
}
window.generaPergamenaDaRarita = generaPergamenaDaRarita;

// Estrae eventuali pergamene dal pool di oggetti magici trovati (25% per oggetto non_comune+).
// Modifica direttamente oggMagiciTrovati sottraendo gli oggetti convertiti in pergamene.
function estraiPergameneDaLootMagico(oggMagiciTrovati) {
    const pergameneOttenute = [];
    const mappa = [['nonComuni', 'non_comune'], ['rari', 'raro'], ['superRari', 'super_raro']];
    mappa.forEach(([chiave, rarita]) => {
        let count = oggMagiciTrovati[chiave] || 0;
        for (let i = 0; i < count; i++) {
            if (Math.random() < 0.25) {
                const perg = generaPergamenaDaRarita(rarita);
                if (perg) {
                    pergameneOttenute.push(perg);
                    oggMagiciTrovati[chiave] -= 1;
                }
            }
        }
    });
    return pergameneOttenute;
}
window.estraiPergameneDaLootMagico = estraiPergameneDaLootMagico;

function getExplorationDangerLevels() {
    return [
        {
            nome: 'Sicura',
            oreMin: 0,
            oreMax: 4,
            time: [{ chance: 20, aumento: 10 }, { chance: 10, aumento: 30 }, { chance: 5, aumento: 50 }],
            lootLost: [{ chance: 10, perdita: 10 }, { chance: 0, perdita: 15 }, { chance: 0, perdita: 20 }],
            ferite: 0,
            fatica: 0
        },
        {
            nome: 'Impegnativa',
            oreMin: 4,
            oreMax: 8,
            time: [{ chance: 25, aumento: 30 }, { chance: 15, aumento: 50 }, { chance: 10, aumento: 70 }],
            lootLost: [{ chance: 16, perdita: 15 }, { chance: 6, perdita: 20 }, { chance: 0, perdita: 30 }],
            ferite: 0,
            fatica: 4
        },
        {
            nome: 'Pericolosa',
            oreMin: 8,
            oreMax: 10,
            time: [{ chance: 30, aumento: 50 }, { chance: 20, aumento: 70 }, { chance: 15, aumento: 90 }],
            lootLost: [{ chance: 22, perdita: 20 }, { chance: 12, perdita: 25 }, { chance: 3, perdita: 40 }],
            ferite: 3,
            fatica: 8
        },
        {
            nome: 'Estrema',
            oreMin: 10,
            oreMax: Infinity,
            time: [{ chance: 35, aumento: 70 }, { chance: 25, aumento: 90 }, { chance: 20, aumento: 110 }],
            lootLost: [{ chance: 44, perdita: 25 }, { chance: 18, perdita: 30 }, { chance: 12, perdita: 50 }],
            ferite: 8,
            fatica: 16
        }
    ];
}

function getDangerLevelByHours(oreTotali) {
    const livelli = getExplorationDangerLevels();
    return livelli.find(l => oreTotali > l.oreMin && oreTotali <= l.oreMax) || livelli[livelli.length - 1];
}

function calcolaProbabilitaEdifici(giornoGioco) {
    const t = Math.max(0, (giornoGioco - 7) / 23);
    const w100 = Math.max(0, 40 * (1 - 0.5 * t));
    const w70 = Math.max(0, 35 * (1 - 0.75 * t));
    const w50 = 20 * (1 + 0.5 * t);
    const w20 = 5 * (1 + 0.25 * t);
    const totale = w100 + w70 + w50 + w20;
    return {
        100: (w100 / totale) * 100,
        70: (w70 / totale) * 100,
        50: (w50 / totale) * 100,
        20: (w20 / totale) * 100
    };
}

function rollStatoEsplorazioneEdificio(giornoGioco) {
    const p = calcolaProbabilitaEdifici(giornoGioco);
    const r = Math.random() * 100;
    if (r <= p[100]) return 100;
    if (r <= p[100] + p[70]) return 70;
    if (r <= p[100] + p[70] + p[50]) return 50;
    return 20;
}

function getStatoEsplorazioneEdificio(chiaveEdificio) {
    window._statoEsplorazioneEdifici = window._statoEsplorazioneEdifici || {};
    if (window._statoEsplorazioneEdifici[chiaveEdificio] == null) {
        const giornoGioco = Math.floor((window.oreTotali || 0) / 24);
        window._statoEsplorazioneEdifici[chiaveEdificio] = rollStatoEsplorazioneEdificio(giornoGioco);
    }
    return window._statoEsplorazioneEdifici[chiaveEdificio];
}

function capTiroByStato(stato) {
    if (stato >= 80) return 20;
    if (stato >= 50) return 17;
    if (stato >= 20) return 14;
    if (stato > 0) return 11;
    return 0;
}

function riduzioneStatoByTiro(tiro) {
    if (tiro < 10) return 5;
    if (tiro <= 15) return 10;
    if (tiro <= 18) return 15;
    return 20;
}

function haStrumentiDaScasso(p) {
    p.initInventarioBase();
    const oggetti = p.inventario?.oggetti || [];
    const armi = p.inventario?.armi || [];
    return oggetti.some(o => String(o).toLowerCase().includes('strumenti da scasso'))
        || armi.some(a => String(a).toLowerCase().includes('strumenti da scasso'));
}

function getBonusScassoEsplorazione(p, usaScassinare) {
    let bonus = 0;
    if (usaScassinare) bonus += 15;
    if (haStrumentiDaScasso(p)) {
        const rating = p.getSkillRating ? p.getSkillRating('Strumenti da scasso') : 0;
        if (rating >= 2) bonus += 20;
        else if (rating >= 1) bonus += 10;
    }
    return bonus;
}

function getExplorationGroupBonus(gruppo, pericoloBonus = 0) {
    const membri = Array.isArray(gruppo) ? gruppo.filter(Boolean) : [];
    if (!membri.length) return pericoloBonus;
    const mediaSurv = membri.reduce((somma, p) => {
        const skill = p && p.getSkillModifierForCheck ? p.getSkillModifierForCheck('Sopravvivenza') : null;
        return somma + (skill && typeof skill.modifier === 'number' ? skill.modifier : 0);
    }, 0) / membri.length;
    return pericoloBonus + mediaSurv;
}

function rollArmiTrovate(diffLevel = 0) {
    const armi = [];
    const bonus = Math.max(-10, Math.min(20, diffLevel * 5));
    const check = (baseProb) => (Math.floor(Math.random() * 100) + 1) <= Math.max(0, baseProb + bonus);
    const d4 = () => Math.floor(Math.random() * 4) + 1;

    if (check(5))  armi.push({ nome: 'Arma da fuoco', qta: 1, tipo: 'arma' });
    if (check(30)) armi.push({ nome: 'Mazze e armi contundenti', qta: 1, tipo: 'arma' });
    if (check(25)) armi.push({ nome: 'Arma con l\'asta', qta: 1, tipo: 'arma' });
    if (check(15)) armi.push({ nome: 'Arco', qta: 1, tipo: 'arma' });
    if (check(20)) armi.push({ nome: 'Lama leggera', qta: 1, tipo: 'arma' });
    if (check(8))  armi.push({ nome: 'Rampino', qta: 1, tipo: 'arma' });
    if (check(10)) armi.push({ nome: 'Balestra', qta: 1, tipo: 'arma' });
    if (check(40)) armi.push({ nome: 'Frecce', qta: d4() * 2 + 2, tipo: 'munizioni' });
    if (check(35)) armi.push({ nome: 'Quadrelli da balestra', qta: d4() + 2, tipo: 'munizioni' });
    if (check(15)) armi.push({ nome: 'Munizioni da arma da fuoco', qta: d4(), tipo: 'munizioni' });
    if (check(10)) armi.push({ nome: 'Strumenti da scasso', qta: 1, tipo: 'oggetto' });

    return armi;
}

function rollMunizioniTrovate(diffLevel = 0) {
    const bonus = Math.max(-10, Math.min(20, diffLevel * 5));
    const roll = Math.random() * 100;
    const chance = Math.max(0, 25 + bonus);
    if (roll > chance) return [];

    const tipo = Math.random() * 100;
    if (tipo <= 40) return [{ nome: 'Frecce', qta: rollDice(1, 8), tipo: 'munizioni' }];
    if (tipo <= 75) return [{ nome: 'Quadrelli da balestra', qta: rollDice(1, 6), tipo: 'munizioni' }];
    return [{ nome: 'Munizioni da arma da fuoco', qta: rollDice(1, 4), tipo: 'munizioni' }];
}

function rollZainoTrovato(diffLevel = 0) {
    const baseChance = 15;
    const finalChance = baseChance + (diffLevel * 5); // +0%, +5%, +10%, +15%

    if ((Math.floor(Math.random() * 100) + 1) > finalChance) return null;

    const roll = Math.floor(Math.random() * 100) + 1;
    if (roll <= 30) return { nome: 'Borsetta', bonus: 1, pesoUnEquipped: 0.1, grado: 1 };
    if (roll <= 56) return { nome: 'Tracolla', bonus: 2, pesoUnEquipped: 0.2, grado: 2 };
    if (roll <= 76) return { nome: 'Zaino Piccolo', bonus: 4, pesoUnEquipped: 0.3, grado: 3 };
    if (roll <= 90) return { nome: 'Zaino da Studente', bonus: 6, pesoUnEquipped: 0.4, grado: 4 };
    if (roll <= 98) return { nome: 'Zaino Capiente', bonus: 9, pesoUnEquipped: 0.5, grado: 5 };
    return { nome: 'Zaino da Esploratore', bonus: 12, pesoUnEquipped: 0.6, grado: 6 };
}

function lootOggettiMagici(diffLevel = 0) {
    const trovati = { comuni: 0, nonComuni: 0, rari: 0, superRari: 0 };
    const roll = () => Math.random() * 100;
    const bonusBase = diffLevel * 5;
    const chanceBase = 35 + bonusBase;

    if (roll() > chanceBase) return trovati;

    const raritaRoll = roll();
    if (raritaRoll <= 50) trovati.comuni = 1;
    else if (raritaRoll <= 80) trovati.nonComuni = 1;
    else if (raritaRoll <= 89) trovati.rari = 1;
    else if (raritaRoll <= 90) trovati.superRari = 1;

    return trovati;
}

async function esplora(idx) {
    const leader = window.party[idx];
    if (!leader) return;
    if (leader.inSpedizione) {
        alert(`${leader.nome} è già segnato "in spedizione" (pannello combattimento). Ritiralo da lì prima di farlo esplorare.`);
        return;
    }
    if (leader.azioneCorrente) {
        alert(`${leader.nome} sta già facendo qualcos'altro (${leader.azioneCorrente.tipo}${leader.azioneCorrente.oreRimanenti !== undefined ? `, ${leader.azioneCorrente.oreRimanenti}h rimanenti` : ''}). Attendi che finisca prima di farlo esplorare di nuovo.`);
        return;
    }
    if (typeof window.puoIniziareAzione === 'function' && !window.puoIniziareAzione(leader, 'esplora')) return;
    if (typeof leader.initInventarioBase === 'function') leader.initInventarioBase();

    if (leader.pesoAttuale > leader.capacitaMax) {
        if (!confirm(`⚠️ Attenzione! ${leader.nome} ha lo zaino già pieno. Non potrà riportare alcun oggetto. Partire lo stesso?`)) return;
    }
        let edifici = [];
    const usaMappa = confirm('Vuoi scegliere gli edifici dalla mappa del campo?\nOK = Mappa, ANNULLA = inserimento manuale');
    if (usaMappa) {
        const scelti = await new Promise(resolve => {
            window.apriMappaCampo({
                selezione: true,
                onConferma: lista => { resolve(lista); window.chiudiMappaCampo(); },
                onChiudi: () => resolve(null)
            });
        });
        if (scelti === null) {
            // Chiusura/annulla esplicita nella mappa: annulla l'intera esplorazione.
            return;
        }
        if (scelti && scelti.length) {
            edifici = scelti.map(e => ({ nome: e.nome, x: e.x, y: e.y, sconosciuto: false, conosciutoDa: 0, zonaOscura: false }));
        } else {
            alert('Seleziona almeno un edificio oppure chiudi la mappa per annullare.');
            return;
        }
    }
    if (!edifici.length) {
        const edificiInput = prompt('Quanti edifici vuoi esplorare? (1-3)', '1');
        const numEdifici = Math.max(1, Math.min(3, parseInt(edificiInput, 10) || 1));
        for (let i = 0; i < numEdifici; i++) {
            const nome = (prompt(`Nome edificio #${i + 1} (es. E12-Piano1)`, `Edificio-${i + 1}`) || `Edificio-${i + 1}`).trim();
            const sconosciuto = confirm(`L'edificio "${nome}" è sconosciuto al gruppo?\nOK = Sì, ANNULLA = No`);
            let conosciutoDa = 0;
            if (sconosciuto) {
                conosciutoDa = Math.max(0, Math.min(3, parseInt(prompt(`Quanti membri del gruppo conoscono già "${nome}"? (0-3)`, '0') || '0', 10)));
            }
            const zonaOscura = confirm(`"${nome}" è in Zona Oscura (non rivelata)?\nOK = Sì (tempo x2), ANNULLA = No`);
            edifici.push({ nome, sconosciuto, conosciutoDa, zonaOscura });
        }
    }
    const conosceScassinare = Array.isArray(leader.incantesimi) && leader.incantesimi.includes('Scassinare');
    const usaScassinare = conosceScassinare
        ? confirm('Usare l\'incantesimo Scassinare durante l\'esplorazione?\n(+15% stato edificio, ma +8% rischio eventi negativi)')
        : false;
    const metaEsplorazione = { edifici, usaScassinare };

    const modRisposta = prompt(`Vuoi che ${leader.nome} esplori da solo o insieme ad altri?\nScrivi "SOLO" o "INSIEME"`, "SOLO");

    if (modRisposta && modRisposta.toUpperCase() === "INSIEME") {
        const disponibili = window.party.filter(p => p !== leader && p.id && !p.inSpedizione && !p.azioneCorrente);
        if (disponibili.length === 0) {
            alert("Non ci sono altri personaggi disponibili in questo momento. Parte da solo.");
            avviaEsplorazioneGruppo(leader, [], metaEsplorazione);
            return;
        }
        let candidatiNomi = disponibili.map((p, i) => `${i}: ${p.nome}`).join('\n');
        let scelti = prompt(`Chi vuoi invitare? Scrivi fino a 2 numeri separati da virgola (es. "0,2").\n${candidatiNomi}`);
        let indiciScelti = [...new Set((scelti || '').split(',').map(n => parseInt(n.trim())).filter(n => !isNaN(n) && n >= 0 && n < disponibili.length))];
        if (indiciScelti.length > 2) {
            alert(`Puoi invitare al massimo 2 compagni. Verranno considerati solo: ${indiciScelti.slice(0, 2).map(i => disponibili[i].nome).join(', ')}.`);
            indiciScelti = indiciScelti.slice(0, 2);
        }
        const destinatari = indiciScelti.map(i => disponibili[i]).filter(p => p && p.id);
        if (destinatari.length === 0) {
            avviaEsplorazioneGruppo(leader, [], metaEsplorazione);
            return;
        }

        // Usa il sistema di inviti server invece delle proposte locali
        inviaInvitiEsplorazione(leader, destinatari, metaEsplorazione);
    } else {
        avviaEsplorazioneGruppo(leader, [], metaEsplorazione);
    }
}

// --- Modal per Master per avviare esplorazioni con parametri ---
window.apriMasterEsploraModal = function(idx, livelliPericolo) {
    const leader = window.party[idx];
    if (!leader) return;
    let modal = document.getElementById('modal-master-esplora');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-master-esplora';
        modal.className = 'modal';
        document.body.appendChild(modal);
    }

    // salvo livelli pericolo globalmente per accesso in conferma
    window.livelliPericolo = livelliPericolo;

    const options = livelliPericolo.map((l, i) => `<option value="${i}">${l.nome} (${l.oreBase}h)</option>`).join('');
    const disponibili = window.party.filter((p, i) => i !== idx && p.id && !p.inSpedizione && !p.azioneCorrente);
    const checkboxes = disponibili.map((p, i) => `<label style="display:block; color:#ddd;"><input type="checkbox" data-idx="${i}"> ${p.nome}</label>`).join('');

    modal.innerHTML = `
        <div class="modal-content" style="max-width:520px;">
            <h2 style="color:#f39c12;">🔎 Esplora - Parametri (Master)</h2>
            <div style="margin-bottom:8px; text-align:left; color:#ccc;">Leader: <strong>${leader.nome}</strong></div>
            <div style="margin-bottom:8px; text-align:left;">
                <label style="color:#ccc;">Pericolosità:</label>
                <select id="master-esplora-pericolo" style="width:100%; background:#222; color:white; border:1px solid #444; padding:6px; margin-top:6px;">
                    ${options}
                </select>
            </div>
            <div style="margin-bottom:8px; text-align:left;">
                <label style="color:#ccc;">Invita compagni (max 2):</label>
                <div id="master-esplora-compagni" style="background:#111; padding:8px; border:1px solid #333; max-height:180px; overflow:auto; margin-top:6px;">
                    ${checkboxes || '<div style="color:#aaa;">Nessun compagno disponibile</div>'}
                </div>
            </div>
            <div class="modal-footer">
                <button class="btn-big btn-cancel" onclick="chiudiModal('modal-master-esplora')">ANNULLA</button>
                <button class="btn-big btn-confirm" onclick="window.confermaMasterEsplora(${idx})">AVVIA</button>
            </div>
        </div>`;
    modal.style.display = 'block';
};

window.confermaMasterEsplora = function(idx) {
    const leader = window.party[idx];
    if (!leader) return;
    const sel = document.getElementById('master-esplora-pericolo');
    const compContainer = document.getElementById('master-esplora-compagni');
    if (!sel) return;
    const pericoloIdx = parseInt(sel.value) || 0;
    const compChecks = compContainer ? Array.from(compContainer.querySelectorAll('input[type=checkbox]')) : [];
    const chosen = compChecks.filter(c => c.checked).slice(0,2).map(c => parseInt(c.dataset.idx));
    const disponibili = window.party.filter((p, i) => i !== idx && p.id && !p.inSpedizione && !p.azioneCorrente);
    const destinatari = chosen.map(i => disponibili[i]).filter(Boolean);

    chiudiModal('modal-master-esplora');
    const orePericolo = [3, 5, 7, 11][Math.max(0, Math.min(3, pericoloIdx))] || 3;
    const metaEsplorazione = {
        edifici: [{ nome: `Esplorazione Master ${Date.now()}`, sconosciuto: false, conosciutoDa: 0, zonaOscura: orePericolo >= 11 }],
        usaScassinare: false
    };
    if (destinatari.length > 0) {
        inviaInvitiEsplorazione(leader, destinatari, metaEsplorazione);
    } else {
        avviaEsplorazioneGruppo(leader, [], metaEsplorazione);
    }
};

async function inviaInvitiEsplorazione(leader, destinatari, metaEsplorazione) {
    const idSpedizione = `sped-${Date.now()}-${leader.id}`;
    try {
        const res = await fetch(apiUrl('/api/inviti'), {
            method: 'POST',
            headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ idSpedizione, mittenteId: leader.id, destinatariIds: destinatari.map(d => d.id) })
        });
        if (!res.ok) throw new Error('Errore invio inviti');
        mostraNotificaInAlto(`${leader.nome} attende risposte per l'esplorazione di gruppo (max 2 minuti)...`, 'info');
        attendiRisposteInviti(idSpedizione, leader, destinatari, metaEsplorazione);
    } catch (e) {
        alert("Errore durante l'invio degli inviti: " + e.message);
        avviaEsplorazioneGruppo(leader, [], metaEsplorazione);
    }
}

function attendiRisposteInviti(idSpedizione, leader, destinatari, metaEsplorazione) {
    const scadenza = Date.now() + 2 * 60 * 1000;
    const interval = setInterval(async () => {
        try {
            const res = await fetch(apiUrl(`/api/inviti?idSpedizione=${encodeURIComponent(idSpedizione)}`), { headers: buildAuthHeaders() });
            const data = await res.json();
            const inviti = data.inviti || [];
            const tuttiRisposti = inviti.length > 0 && inviti.every(i => i.stato !== 'in_attesa');
            if (tuttiRisposti || Date.now() >= scadenza) {
                clearInterval(interval);
                const accettatiIds = inviti.filter(i => i.stato === 'accettato').map(i => i.destinatario_personaggio_id);
                const compagni = destinatari.filter(d => accettatiIds.includes(d.id)).slice(0, 2);
                if (accettatiIds.length > 2) {
                    mostraNotificaInAlto(`Solo i primi 2 che hanno accettato partiranno con ${leader.nome}.`, 'avviso');
                }
                avviaEsplorazioneGruppo(leader, compagni, metaEsplorazione);
            }
        } catch (e) {
            console.warn('Errore polling inviti:', e);
        }
    }, 4000);
}

function avviaEsplorazioneGruppo(leader, compagni, metaEsplorazione = {}) {
    const gruppoSpedizione = [leader, ...compagni];
    gruppoSpedizione.forEach(p => { if (typeof p.initInventarioBase === 'function') p.initInventarioBase(); });
    const numCompagni = gruppoSpedizione.length - 1;
    const edifici = Array.isArray(metaEsplorazione.edifici) ? metaEsplorazione.edifici.slice(0, 3) : [{ nome: 'Edificio', sconosciuto: false, conosciutoDa: 0, zonaOscura: false }];

    const oreBaseSpedizione = edifici.reduce((tot, e) => {
        let oreEdificio = 2;
        if (e.sconosciuto) {
            const riduzione = Math.max(0, Math.min(3, parseInt(e.conosciutoDa, 10) || 0));
            oreEdificio += Math.max(0, 3 - riduzione);
        }
        if (e.zonaOscura) oreEdificio *= 2;
        return tot + oreEdificio;
    }, 0);

    const dangerBase = getDangerLevelByHours(oreBaseSpedizione);

    let totaleAumentoTempo = 0;
    gruppoSpedizione.forEach(p => {
        let { timePenalty } = calcolaEventiPericolo(p, dangerBase.nome, numCompagni, metaEsplorazione, gruppoSpedizione);
        if (numCompagni === 0 && p.hasPerk && p.hasPerk('Pessimo orientamento')) {
            if (Math.floor(Math.random() * 100) + 1 <= 70) {
                timePenalty += 85;
                alert(`🧭 ${p.nome} ha Pessimo Orientamento e ha perso l'orientamento!`);
            }
        }
        totaleAumentoTempo += timePenalty;
    });

    const mediaAumentoTempo = totaleAumentoTempo / gruppoSpedizione.length;
    let oreSpedizione = Math.max(1, Math.round(oreBaseSpedizione * (1 + (mediaAumentoTempo / 100))));
    const pericoloFinale = getDangerLevelByHours(oreSpedizione);
    const bonusSpedizione = getExplorationGroupBonus(gruppoSpedizione, 0);
    const staminaDaConsumare = Math.ceil(oreSpedizione / 4);

// PERK: Abbandono — rifiuta l'esplorazione in solitaria se dura più di 3 ore
    if (numCompagni === 0 && leader.hasPerk && leader.hasPerk('Abbandono') && oreSpedizione > 3) {
        alert(`${leader.nome} ha paura di rimanere da solo, si rifiuta di andare via da solo.`);
        return;
    }

    alert(`Il gruppo parte per un'esplorazione ${pericoloFinale.nome}${compagni.length ? ' insieme a ' + compagni.map(c => c.nome).join(', ') : ' da solo'}.\nEdifici: ${edifici.map(e => e.nome).join(', ')}\nDurata base: ${oreBaseSpedizione}h | Durata prevista: ${oreSpedizione}h | Stamina richiesta: ${staminaDaConsumare} tacca/e`);

    const idSpedizioneGlobale = Date.now();
    gruppoSpedizione.forEach(p => {
        p.azioneCorrente = {
            tipo: 'esplora',
            idSpedizione: idSpedizioneGlobale,
            pericoloNome: pericoloFinale.nome,
            bonusSpedizione,
            livelloPericolo: getExplorationDangerLevels().findIndex(l => l.nome === pericoloFinale.nome),
            numCompagni,
            oreTotali: oreSpedizione,
            oreRimanenti: oreSpedizione,
            staminaDaConsumare,
            isLeader: p === leader,
            membri: gruppoSpedizione.map(m => m.nome),
            metaEsplorazione
        };
        salvaPersonaggioCloud(p); // Salva lo stato aggiornato
    });

    if (typeof aggiornaInterfaccia === 'function') aggiornaInterfaccia();
}

function getModificatoreRischioPercentuale(p, numCompagni, metaEsplorazione = {}) {
    let mod = 0;
    mod += -Math.min(50, numCompagni * 25);
    const preparazione = (p.timers && ((p.timers.buffFame > 0 ? 1 : 0) + (p.timers.buffSete > 0 ? 1 : 0) + (p.timers.buffSonno > 0 ? 1 : 0))) || 0;
    mod += -Math.min(12, preparazione * 4);
    const haProvviste = (p.inventario?.consumabili || []).some(c => String(c?.nome || c).toLowerCase().includes('provviste'));
    if (haProvviste) mod -= 2;
    mod += (p.faticaTotale || 0) * 15;
    if ((p.puntiFeritaReali || 0) < 4) mod += 10;
    if (metaEsplorazione.usaScassinare && (p.incantesimi || []).includes('Scassinare')) mod += 8;
    return mod;
}

function calcolaEventiPericolo(p, pericoloNome, numCompagni, metaEsplorazione = {}, gruppo = []) {
    const livello = getExplorationDangerLevels().find(l => l.nome === pericoloNome) || getExplorationDangerLevels()[0];
    const modRischio = getModificatoreRischioPercentuale(p, numCompagni, metaEsplorazione);
    const calcProb = (baseProb) => {
        const prob = baseProb + ((baseProb * modRischio) / 100);
        return Math.max(0, Math.min(100, prob));
    };

    const d100 = () => Math.floor(Math.random() * 100) + 1;
    let risultati = { timePenalty: 0, lootLost: 0, hpDamage: 0, fatigueStagies: 0 };

    const timeChances = [...(livello.time || [])].sort((a, b) => b.chance - a.chance);
    for (const tc of timeChances) {
        if (d100() <= calcProb(tc.chance)) {
            risultati.timePenalty = Math.max(risultati.timePenalty, tc.aumento || 0);
            break;
        }
    }

    const lootChances = [...(livello.lootLost || [])].sort((a, b) => (b.chance || 0) - (a.chance || 0));
    for (const lc of lootChances) {
        if (d100() <= calcProb(lc.chance || 0)) {
            risultati.lootLost = Math.max(risultati.lootLost, lc.perdita || 0);
            break;
        }
    }

    const hpChance = calcProb(livello.ferite || 0);
    if (hpChance > 0 && d100() <= hpChance) {
        risultati.hpDamage = 1;
    }

    const fatigueChance = calcProb(livello.fatica || 0);
    if (fatigueChance > 0 && d100() <= fatigueChance) {
        risultati.fatigueStagies = 1;
    }

    return risultati;
}

function lootCiboAcqua(tiro) {
    if (tiro <= 2) return rollDice(1, 4) / 2;
    if (tiro <= 4) return rollDice(1, 4);
    if (tiro <= 9) return rollDice(1, 6);
    if (tiro <= 13) return rollDice(1, 6) + 2;
    if (tiro <= 17) return rollDice(1, 8) + 4;
    if (tiro <= 19) return rollDice(1, 8) + 6;
    return rollDice(1, 10) + 8;
}

function lootPiattiDeliziosi(tiro) {
    if (tiro <= 9) return 0;
    if (tiro <= 13) return 1;
    if (tiro <= 17) return 2;
    if (tiro <= 19) return rollDice(1, 4) + 1;
    return 3 + rollDice(1, 4);
}

function terminaEsplorazione(p) {
    if (!p) return;
       try {
        const act = p.azioneCorrente || {};
    const baseBonus = act.bonusSpedizione !== undefined ? act.bonusSpedizione : getExplorationBonus(p);
        let bonus = baseBonus;
        const diffLevel = act.livelloPericolo || 0;
        const numCompagni = act.numCompagni || 0;
    const pericoloNome = act.pericoloNome || (getExplorationDangerLevels()[diffLevel] || getExplorationDangerLevels()[0]).nome;
    const metaEsplorazione = act.metaEsplorazione || {};

        if (numCompagni === 0 && p.hasPerk && p.hasPerk('Solitario')) {
            bonus += 1;
        }

        const pericoli = calcolaEventiPericolo(p, pericoloNome, numCompagni, metaEsplorazione);
        const skill = p.getSkillModifierForCheck ? p.getSkillModifierForCheck('Sopravvivenza') : {
            modifier: 0,
            advantage: false,
            disadvantage: false
        };

        // Tiri standard base
        const edifici = Array.isArray(metaEsplorazione.edifici) && metaEsplorazione.edifici.length
            ? metaEsplorazione.edifici
            : [{ nome: 'Edificio generico' }];
         const conCoordinate = edifici.filter(e => Number.isInteger(e.x) && Number.isInteger(e.y));
        if (conCoordinate.length && p.id) {
            fetch(apiUrl('/api/mappa/esplora-rivela'), {
                method: 'POST',
                headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ personaggioId: p.id, edifici: conCoordinate.map(e => ({ x: e.x, y: e.y })) })
            }).catch(err => console.warn('Rivelazione mappa fallita:', err));
        }
        const statoMedioBase = edifici.reduce((somma, e) => somma + getStatoEsplorazioneEdificio(e.nome), 0) / edifici.length;
        const bonusScasso = getBonusScassoEsplorazione(p, !!metaEsplorazione.usaScassinare);
        const statoEffettivo = Math.min(100, Math.round(statoMedioBase * (1 + bonusScasso / 100)));
        const capTiro = capTiroByStato(statoEffettivo);

        if (capTiro <= 0) {
            mostraNotificaInAlto(`${p.nome}: l'area è totalmente ripulita (grado 0%), nessun bottino trovato.`, 'avviso');
            p.azioneCorrente = null;
            if (typeof window.salvaPersonaggioCloud === 'function') window.salvaPersonaggioCloud(p);
            aggiornaInterfaccia();
            return;
        }

        const mediciTiro = Math.min(capTiro, rollD20WithAdv(skill.advantage, skill.disadvantage) + bonus);
        const ingranaggiTiro = Math.min(capTiro, rollD20WithAdv(skill.advantage, skill.disadvantage) + bonus);
        const alchemiciTiro = Math.min(capTiro, rollD20WithAdv(skill.advantage, skill.disadvantage) + bonus);
        const ciboTiro = Math.min(capTiro, rollD20WithAdv(skill.advantage, skill.disadvantage) + bonus);
        const acquaTiro = Math.min(capTiro, rollD20WithAdv(skill.advantage, skill.disadvantage) + bonus) * 1.25;
        const booksTiro = Math.min(capTiro, (typeof rollD20 === 'function' ? rollD20() : Math.floor(Math.random() * 20) + 1) + bonus);

        // Generazione base
        let medici = lootMedici(mediciTiro);
        let ingranaggi = lootIngranaggi(ingranaggiTiro);
        let alchemici = lootAlchemici(alchemiciTiro);
        let cibo = lootCiboAcqua(ciboTiro);
        let acqua = lootCiboAcqua(acquaTiro);
        let deliziosi = lootPiattiDeliziosi(ciboTiro);
        let booksFound = lootBooks(booksTiro);

        // Generazione oggetti speciali
        const bonusTrovate = Math.round(bonus);
        let oggMagiciTrovati = (typeof lootOggettiMagici === 'function') ? lootOggettiMagici(bonusTrovate) : {
            comuni: 0,
            nonComuni: 0,
            rari: 0,
            superRari: 0
        };
        const pergameneTrovate = estraiPergameneDaLootMagico(oggMagiciTrovati);
        let armiTrovate = [...rollArmiTrovate(bonusTrovate), ...rollMunizioniTrovate(bonusTrovate)];

        // --- APPLICAZIONE MALUS LOOT PERSO ---
        if (pericoli.lootLost > 0) {
            const ritieni = 1 - (pericoli.lootLost / 100);
            medici.base = Math.floor(medici.base * ritieni);
            medici.avanzati = Math.floor(medici.avanzati * ritieni);
            medici.critici = Math.floor(medici.critici * ritieni);
            ingranaggi = Math.floor(ingranaggi * ritieni);
            alchemici = Math.floor(alchemici * ritieni);
            cibo = Math.floor(cibo * ritieni);
            acqua = Math.floor(acqua * ritieni);
            deliziosi = Math.floor(deliziosi * ritieni);
            booksFound = Math.floor(booksFound * ritieni);

            armiTrovate = armiTrovate.filter(arma => {
                if (arma.tipo === 'arma') {
                    return Math.random() > (pericoli.lootLost / 100);
                } else {
                    arma.qta = Math.floor(arma.qta * ritieni);
                    return arma.qta > 0;
                }
            });
        }

        // --- APPLICAZIONE DANNI FISICI ---
        if (pericoli.hpDamage > 0) {
            if (typeof p.subisciDanno === 'function') {
                p.subisciDanno(pericoli.hpDamage);
            } else {
                // In esplorazione AFK non si muore mai.
                p.puntiFeritaReali = Math.max(1, p.puntiFeritaReali - pericoli.hpDamage);
            }
        }
        if (pericoli.fatigueStagies > 0 && typeof p.faticaBase !== 'undefined') p.faticaBase += pericoli.fatigueStagies;

        // --- ASSEGNAZIONE MAGAZZINO ---
        p.initInventarioBase();
        p.inventario.alchemici = (p.inventario.alchemici || 0) + alchemici;
        p.inventario.ingranaggi = (p.inventario.ingranaggi || 0) + ingranaggi;
        p.inventario.medBase = (p.inventario.medBase || 0) + medici.base;
        p.inventario.medAvanzati = (p.inventario.medAvanzati || 0) + medici.avanzati;
        p.inventario.medCritici = (p.inventario.medCritici || 0) + medici.critici;
        p.inventario.cibo = (p.inventario.cibo || 0) + cibo;
        p.inventario.acqua = (p.inventario.acqua || 0) + acqua;
        p.inventario.piattiDeliziosi = (p.inventario.piattiDeliziosi || 0) + deliziosi;
        let nuovoZaino = rollZainoTrovato(diffLevel);
        if (nuovoZaino) {
            p.initInventarioBase();
            if (!p.zainoEquipaggiato || nuovoZaino.bonus > p.zainoEquipaggiato.bonus) {
                if (p.zainoEquipaggiato) p.inventario.zaini.push(p.zainoEquipaggiato);
                p.zainoEquipaggiato = nuovoZaino;
                mostraNotificaInAlto(`${p.nome} ha trovato e indossato: ${nuovoZaino.nome}!`, 'successo');
            } else {
                p.inventario.zaini.push(nuovoZaino);
                mostraNotificaInAlto(`${p.nome} ha trovato uno zaino (${nuovoZaino.nome}) e lo porta con sé.`, 'successo');
            }
        }
        if (p.pesoAttuale > p.capacitaMax) {
            apriSceltaEccedenza(party.indexOf(p));
        }

        // Oggetti magici e armi restano a gestione di gruppo/master (vanno diretti in magazzino)
        magazzino.oggettiMagici.comuni += oggMagiciTrovati.comuni;
        magazzino.oggettiMagici.nonComuni += oggMagiciTrovati.nonComuni;
        magazzino.oggettiMagici.rari += oggMagiciTrovati.rari;
        magazzino.oggettiMagici.superRari += oggMagiciTrovati.superRari;

                // Crea istanze concrete (con def, cariche, effetto specifico) per ogni oggetto trovato
        if (typeof window.creaIstanzaOggettoMagico === 'function') {
            magazzino.oggettiMagiciIstanze = magazzino.oggettiMagiciIstanze || [];
            const mapRarita = [
                ['comune', oggMagiciTrovati.comuni],
                ['non_comune', oggMagiciTrovati.nonComuni],
                ['raro', oggMagiciTrovati.rari],
                ['super_raro', oggMagiciTrovati.superRari]
            ];
            mapRarita.forEach(([rarita, count]) => {
                for (let i = 0; i < count; i++) {
                    const istanza = window.creaIstanzaOggettoMagico(rarita);
                    if (istanza) magazzino.oggettiMagiciIstanze.push(istanza);
                }
            });
        }
        if (pergameneTrovate.length > 0) {
            magazzino.pergamene = magazzino.pergamene || [];
            pergameneTrovate.forEach(p => magazzino.pergamene.push(p));
        }

        if (!magazzino.armiTrovate) magazzino.armiTrovate = [];
        if (!magazzino.armi) magazzino.armi = [];
        if (!magazzino.oggetti) magazzino.oggetti = [];
        let infoArmiStr = "";
        if (armiTrovate.length > 0) {
            armiTrovate.forEach(arma => {
                if (arma.tipo === 'arma') {
                    for (let i = 0; i < (arma.qta || 1); i++) {
                        const nomeArma = arma.nome;
                        magazzino.armi.push(nomeArma);
                        magazzino.armiTrovate.push({ nome: nomeArma, qta: 1, tipo: 'arma' });
                        infoArmiStr += `  - ${nomeArma} (x1)\n`;
                    }
                } else if (arma.tipo === 'oggetto') {
                    for (let i = 0; i < (arma.qta || 1); i++) {
                        magazzino.oggetti.push(arma.nome);
                    }
                    infoArmiStr += `  - ${arma.nome} (x${arma.qta || 1})\n`;
                } else {
                    magazzino.armiTrovate.push(arma);
                    infoArmiStr += `  - ${arma.nome} (x${arma.qta})\n`;
                }
            });
        }

        // Riduce il grado esplorazione edificio in base ai tiri effettuati.
        const riduzione = riduzioneStatoByTiro(Math.max(mediciTiro, ingranaggiTiro, alchemiciTiro, ciboTiro, booksTiro));
        edifici.forEach(e => {
            const corrente = getStatoEsplorazioneEdificio(e.nome);
            window._statoEsplorazioneEdifici[e.nome] = Math.max(0, corrente - riduzione);
        });

        let infoMagica = "";
        if (oggMagiciTrovati.comuni > 0) infoMagica += `• Oggetti Magici Comuni: +${oggMagiciTrovati.comuni}\n`;
        if (oggMagiciTrovati.nonComuni > 0) infoMagica += `• Oggetti Magici Non Comuni: +${oggMagiciTrovati.nonComuni}\n`;
        if (oggMagiciTrovati.rari > 0) infoMagica += `• Oggetti Magici Rari: +${oggMagiciTrovati.rari}\n`;
        if (oggMagiciTrovati.superRari > 0) infoMagica += `• 🌟 Oggetti Magici SUPER RARI: +${oggMagiciTrovati.superRari}\n`;
        if (pergameneTrovate.length > 0) {
            infoMagica += `• 📜 Pergamene: +${pergameneTrovate.length} (${pergameneTrovate.map(p => p.tipo === 'vuota' ? `vuota Lv${p.maxLivello}` : `"${p.spellNome}"`).join(', ')})\n`;
        }

        let infoMalus = "";
        if (pericoli.lootLost > 0) infoMalus += `⚠️ Bottino perso durante la via: -${pericoli.lootLost}%\n`;
        if (pericoli.hpDamage > 0) infoMalus += `🩸 Ferite subite: -${pericoli.hpDamage} PF\n`;
        if (pericoli.fatigueStagies > 0) infoMalus += `😓 Fatica aumentata: +${pericoli.fatigueStagies} stadi\n`;

        alert(`Esplorazione completata da ${p.nome}!\n\nRisultati:\n` +
            `• Materiali alchemici: +${alchemici}\n` +
            `• Ingranaggi: +${ingranaggi}\n` +
            `• Medici: base +${medici.base}, avz +${medici.avanzati}, crit +${medici.critici}\n` +
            `• Cibo: +${cibo}\n` +
            `• Acqua: +${acqua}\n` +
            `${deliziosi > 0 ? `• Piatti deliziosi: +${deliziosi}\n` : ''}` +
            `• Libri: +${booksFound}\n` +
            `${infoArmiStr ? `• ⚔️ Armi/Munizioni Trovate:\n${infoArmiStr}` : ''}` +
            infoMagica + "\n" +
            (infoMalus ? `\n--- EVENTI AVVERSI ---\n${infoMalus}` : "Nessun evento avverso!")
        );
        if (typeof window.salvaPersonaggioCloud === 'function') {
            window.salvaPersonaggioCloud(p);
        }
                if (typeof window.updateMagazzinoFields === 'function') {
            window.updateMagazzinoFields({
                oggettiMagici: magazzino.oggettiMagici,
                oggettiMagiciIstanze: magazzino.oggettiMagiciIstanze,
                libri: magazzino.libri,
                armiTrovate: magazzino.armiTrovate,
                pergamene: magazzino.pergamene
            });
        }
        p.azioneCorrente = null;
        if (typeof window.apriGestioneRitorno === 'function') {
            window.apriGestioneRitorno(party.indexOf(p));
        }
        // Riepilogo per la notifica
        let msgNotifica = `Esplorazione completata da ${p.nome}!\n`;
        msgNotifica += `• Alchemici: +${alchemici}\n• Ingranaggi: +${ingranaggi}\n`;
        msgNotifica += `• Medici: base +${medici.base}, avz +${medici.avanzati}, crit +${medici.critici}\n`;
        msgNotifica += `• Cibo: +${cibo}\n• Acqua: +${acqua}\n`;
        if (deliziosi > 0) msgNotifica += `• Piatti deliziosi: +${deliziosi}\n`;
        if (booksFound > 0) msgNotifica += `• Libri: +${booksFound}\n`;
        if (infoArmiStr) msgNotifica += `• Armi: ${infoArmiStr}`;
        if (infoMagica) msgNotifica += infoMagica;
        if (infoMalus) msgNotifica += `\n${infoMalus}`;
        mostraNotificaInAlto(msgNotifica, 'successo');
        aggiornaInterfaccia();
    } catch (e) {
        console.error('Errore in terminaEsplorazione:', e);
        if (typeof mostraNotificaInAlto === 'function') {
            mostraNotificaInAlto(`⚠️ Esplorazione di ${p.nome} terminata con errore: ${e.message}`, 'pericolo');
        }
        p.azioneCorrente = null;
        if (typeof salvaPersonaggioCloud === 'function') salvaPersonaggioCloud(p);
        aggiornaInterfaccia();
    }
}
function apriSceltaEccedenza(idx) {
    const p = party[idx];
    if (!p) return;
    let modal = document.getElementById('modal-eccedenza');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-eccedenza';
        modal.className = 'modal';
        document.body.appendChild(modal);
    }
    renderEccedenzaModal(idx);
    modal.style.display = 'block';
}

   function getExplorationBonus(p) {
       let bonus = 0;
       if (p.hasPerk && p.hasPerk('Ricercatore')) bonus += 1;
       if (p.hasPerk && p.hasPerk('Raccattatore')) bonus += 2;
       return bonus;
   }

function renderEccedenzaModal(idx) {
    const p = party[idx];
    const modal = document.getElementById('modal-eccedenza');
    const eccedenza = +(p.pesoAttuale - p.capacitaMax).toFixed(2);

    const campi = [
        { key: 'cibo', label: 'Cibo', peso: 1 },
        { key: 'acqua', label: 'Acqua', peso: 1 },
        { key: 'ingranaggi', label: 'Ingranaggi', peso: 0.1 },
        { key: 'alchemici', label: 'Materiali Alchemici', peso: 1/6 },
        { key: 'medBase', label: 'Medici Base', peso: 0.1 },
        { key: 'medAvanzati', label: 'Medici Avanzati', peso: 0.2 },
        { key: 'medCritici', label: 'Medici Critici', peso: 0.3 }
    ];

    modal.innerHTML = `
        <div class="modal-content" style="max-width:520px;">
            <h2 style="color:#e74c3c;">⚠️ ZAINO PIENO — ${p.nome}</h2>
            <p style="color:#ddd;">Peso attuale: ${p.pesoAttuale.toFixed(2)} / Capacità: ${p.capacitaMax} (eccedenza: <span id="ecc-residua">${eccedenza}</span>)</p>
            <p style="color:#aaa; font-size:0.85rem;">Le quantità suggerite coprono esattamente l'eccedenza.</p>
            <div style="display:grid; gap:8px; text-align:left; margin:12px 0;">
                ${campi.filter(c => (p.inventario[c.key] || 0) > 0).map(c => {
                    const suggerito = Math.min(p.inventario[c.key], Math.max(0, Math.ceil((eccedenza / c.peso) * 100) / 100));
                    return `
                    <div style="display:flex; justify-content:space-between; align-items:center; background:#111; padding:6px; border:1px solid #333;">
                        <span>${c.label} (hai ${p.inventario[c.key].toFixed ? p.inventario[c.key].toFixed(1) : p.inventario[c.key]}, peso/u ${c.peso.toFixed(2)})</span>
                        <div>
                            <input type="number" id="ecc-${c.key}" data-peso="${c.peso}" min="0" max="${p.inventario[c.key]}" value="${suggerito}" style="width:70px;" oninput="window.aggiornaEccedenzaResidua(${idx})">
                            <span style="color:#888; font-size:0.75rem;">da lasciare</span>
                        </div>
                    </div>`;
                }).join('')}
            </div>
            <div class="modal-footer">
                <button class="btn-big btn-confirm" onclick="confermaEccedenza(${idx})">DEPOSITA E CONFERMA</button>
            </div>
        </div>`;
}

window.aggiornaEccedenzaResidua = function(idx) {
    const p = party[idx];
    if (!p) return;
    let pesoLasciato = 0;
    document.querySelectorAll('#modal-eccedenza input[id^="ecc-"]').forEach(input => {
        pesoLasciato += (parseFloat(input.dataset.peso) || 0) * (parseFloat(input.value) || 0);
    });
    const span = document.getElementById('ecc-residua');
    if (span) span.textContent = Math.max(0, +(p.pesoAttuale - p.capacitaMax - pesoLasciato).toFixed(2));
};

function confermaEccedenza(idx) {
    const p = party[idx];
    const campi = ['cibo', 'acqua', 'ingranaggi', 'alchemici', 'medBase', 'medAvanzati', 'medCritici'];
    const mapMagazzino = { medBase: 'materialiMedici.base', medAvanzati: 'materialiMedici.avanzati', medCritici: 'materialiMedici.critici', alchemici: 'materialiAlchemici' };

    campi.forEach(key => {
        const input = document.getElementById(`ecc-${key}`);
        if (!input) return;
        let qty = parseFloat(input.value);
        if (isNaN(qty) || qty <= 0) return;
        qty = Math.min(qty, p.inventario[key] || 0);
        p.inventario[key] = Math.max(0, (p.inventario[key] || 0) - qty);

        if (key === 'medBase') magazzino.materialiMedici.base = (magazzino.materialiMedici.base || 0) + qty;
        else if (key === 'medAvanzati') magazzino.materialiMedici.avanzati = (magazzino.materialiMedici.avanzati || 0) + qty;
        else if (key === 'medCritici') magazzino.materialiMedici.critici = (magazzino.materialiMedici.critici || 0) + qty;
        else if (key === 'alchemici') magazzino.materialiAlchemici = (magazzino.materialiAlchemici || 0) + qty;
        else magazzino[key] = (magazzino[key] || 0) + qty;
    });

    if (typeof window.updateMagazzinoFields === 'function') {
        window.updateMagazzinoFields({
            materialiMedici: magazzino.materialiMedici,
            materialiAlchemici: magazzino.materialiAlchemici,
            cibo: magazzino.cibo,
            acqua: magazzino.acqua,
            ingranaggi: magazzino.ingranaggi
        });
    }

    if (p.pesoAttuale > p.capacitaMax) {
        alert('Ancora sopra la capacità: lascia altro materiale.');
        renderEccedenzaModal(idx);
        return;
    }

    document.getElementById('modal-eccedenza').style.display = 'none';
    if (typeof salvaPersonaggioCloud === 'function') salvaPersonaggioCloud(p);
    aggiornaInterfaccia();
}

window.annullaEsplorazionePerMorte = function annullaEsplorazionePerMorte(personaggio) {
    const azione = personaggio.azioneCorrente;
    if (!azione || azione.tipo !== 'esplora') return;
    const idSpedizione = azione.idSpedizione;
    if (!idSpedizione) return;
    const membri = party.filter(p => p.azioneCorrente && p.azioneCorrente.idSpedizione === idSpedizione);
    membri.forEach(m => {
        if (m === personaggio) return;
        m.inSpedizione = false;
        m.azioneCorrente = null;
        mostraNotificaInAlto(`${m.nome} è stato ritirato dall'esplorazione a causa della morte di ${personaggio.nome}.`, 'pericolo');
        salvaPersonaggioCloud(m);
    });
}

window.apriSceltaEccedenza = apriSceltaEccedenza;
window.confermaEccedenza = confermaEccedenza;
// Esposizioni globali
window.mandaTuttiInSpedizione = mandaTuttiInSpedizione;
window.chiudiSpedizione = chiudiSpedizione;
window.ritiraTutti = ritiraTutti;
window.spedisciPersonaggio = spedisciPersonaggio;
window.openSpedizioneModal = openSpedizioneModal;
window.ritiraPersonaggio = ritiraPersonaggio;
window.inviaInvitiEsplorazione = inviaInvitiEsplorazione;
window.avviaEsplorazioneGruppo = avviaEsplorazioneGruppo;
window.esplora = esplora;
window.rollArmiTrovate = rollArmiTrovate;
window.rollZainoTrovato = rollZainoTrovato;
window.segnaVittoria = segnaVittoria;
window.getExplorationBonus = getExplorationBonus;
window.terminaEsplorazione = terminaEsplorazione;
window.AZIONI_RIPRISTINO = window.AZIONI_RIPRISTINO || {};
window.AZIONI_RIPRISTINO.esplora = (p, a) =>
    (a && a.mappa) ? window.terminaEsplorazioneMappa(p, a) : terminaEsplorazione(p);