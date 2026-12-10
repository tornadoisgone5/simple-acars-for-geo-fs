// ==UserScript==
// @name         Simple ACARS - GeoFS link
// @namespace    quicktrack-acars
// @version      1.9
// @description  Sends your GeoFS aircraft to Simple ACARS running on this computer (Windows or Mac).
// @match        https://www.geo-fs.com/geofs.php*
// @match        https://geo-fs.com/geofs.php*
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      127.0.0.1
// @run-at       document-end
// ==/UserScript==

// How it works: a few times a second this reads where your plane is
// and sends it to Simple ACARS on this computer (nothing goes anywhere
// else - Simple ACARS does the talking to your airline's website).
// Start Simple ACARS first. If you changed "GeoFS link port" in the Simple ACARS
// settings, change PORT below to match.

(function () {
    'use strict';
    var PORT = 49080;

    var W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    var last = null, gs = 0, busy = false, lastOk = 0, box = null;

    // GeoFS names its planes in plain words; Simple ACARS and the website want ICAO type codes
    var TYPES = [
        [/a380/i, 'A388'], [/a350/i, 'A359'], [/a340/i, 'A346'], [/a330/i, 'A333'], [/a321/i, 'A321'],
        [/a320\s*neo|a20n/i, 'A20N'], [/a320/i, 'A320'], [/a319/i, 'A319'], [/a318/i, 'A318'],
        [/a220|cs300/i, 'BCS3'], [/737.?max|737-8|b38m/i, 'B38M'], [/737.?700/i, 'B737'],
        [/737/i, 'B738'], [/747.?8/i, 'B748'], [/747/i, 'B744'], [/757/i, 'B752'], [/767/i, 'B763'],
        [/777.?300|777-3|77w/i, 'B77W'], [/777/i, 'B772'], [/787.?10/i, 'B78X'], [/787/i, 'B789'],
        [/concorde/i, 'CONC'], [/md.?11/i, 'MD11'], [/dc.?3/i, 'DC3'], [/crj.?900/i, 'CRJ9'],
        [/crj/i, 'CRJ7'], [/e.?190/i, 'E190'], [/e.?170|e.?jet/i, 'E170'], [/atr.?72/i, 'AT76'],
        [/q400|dash.?8/i, 'DH8D'], [/king ?air/i, 'BE20'], [/172/i, 'C172'], [/cub/i, 'J3'],
        [/pc.?7|pilatus/i, 'PC7'], [/f.?16/i, 'F16'], [/f.?18|hornet/i, 'F18'], [/spitfire/i, 'SPIT']
    ];

    function icaoFor(name) {
        for (var i = 0; i < TYPES.length; i++) if (TYPES[i][0].test(name)) return TYPES[i][1];
        return '';
    }

    function nmBetween(a1, o1, a2, o2) {
        var r = Math.PI / 180, dA = (a2 - a1) * r, dO = (o2 - o1) * r;
        var h = Math.sin(dA / 2) * Math.sin(dA / 2) +
                Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dO / 2) * Math.sin(dO / 2);
        return 3440.065 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    }

    function read() {
        var g = W.geofs;
        if (!g || !g.aircraft || !g.aircraft.instance || !g.animation) return null;
        var ac = g.aircraft.instance, v = g.animation.values || {}, lla = ac.llaLocation;
        if (!lla || isNaN(lla[0])) return null;
        var now = Date.now(), lat = lla[0], lon = lla[1];
        // GeoFS has no ground speed value we can count on, so work it out
        if (last && now > last.t) {
            var kt = nmBetween(last.lat, last.lon, lat, lon) / ((now - last.t) / 3600000);
            if (kt < 2000) gs = gs * 0.6 + kt * 0.4;
        }
        last = { t: now, lat: lat, lon: lon };
        var name = '';
        try { name = ac.aircraftRecord.name || ''; } catch (e) { }
        var d = {
            lat: lat.toFixed(6), lon: lon.toFixed(6),
            alt: Math.round(v.altitude != null ? v.altitude : lla[2] * 3.28084),
            agl: Math.round(v.haglFeet || 0),
            gs: Math.round(gs),
            hdg: Math.round(v.heading360 || 0),
            vs: Math.round(v.climbrate || 0),
            gnd: v.groundContact ? 1 : 0,
            icao: icaoFor(name)
        };
        // for the safety checks, when this GeoFS version has them
        if (typeof v.kias === 'number' && isFinite(v.kias)) d.ias = Math.round(v.kias);
        if (typeof v.atilt === 'number' && typeof v.aroll === 'number' && isFinite(v.atilt) && isFinite(v.aroll)) {
            d.pitch = v.atilt.toFixed(1);
            d.bank = (-v.aroll).toFixed(1);
        }
        return d;
    }

    function status(ok) {
        if (!box) {
            box = document.createElement('div');
            box.title = 'Simple ACARS link - click to hide';
            box.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:99999;padding:2px 6px;' +
                'font:11px Tahoma,Verdana,sans-serif;background:#c0c0c0;color:#000;' +
                'border:2px outset #e0e0e0;cursor:pointer;user-select:none';
            box.onclick = function () { box.style.display = 'none'; };
            document.body.appendChild(box);
        }
        box.innerHTML = '<b style="color:#000080">Simple ACARS</b> ' + (ok
            ? '<span style="color:#006000">&#9679;</span> sending'
            : '<span style="color:#c00000">&#9679;</span> Simple ACARS isn\'t running');
    }

    function send(d) {
        var body = Object.keys(d).map(function (k) { return k + '=' + encodeURIComponent(d[k]); }).join('&');
        var url = 'http://127.0.0.1:' + PORT + '/geofs';
        busy = true;
        function done(ok) { busy = false; if (ok) lastOk = Date.now(); }
        if (typeof GM_xmlhttpRequest === 'function') {
            GM_xmlhttpRequest({
                method: 'POST', url: url, data: body, timeout: 2000,
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                onload: function (r) { done(r.status === 200); },
                onerror: function () { done(false); },
                ontimeout: function () { done(false); }
            });
        } else {
            fetch(url, { method: 'POST', body: body, headers: { 'Content-Type': 'text/plain' } })
                .then(function (r) { done(r.ok); }, function () { done(false); });
        }
    }

    setInterval(function () {
        var d = null;
        try { d = read(); } catch (e) { }
        if (d && !busy) send(d);
    }, 250);
    setInterval(function () {
        if (document.body) status(Date.now() - lastOk < 3000);
    }, 1000);
})();
