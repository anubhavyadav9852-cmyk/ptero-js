/* Shows a floating "Create Free Server" button on the dashboard, only for users
 * who are still eligible (never claimed, own no server). The server decides
 * eligibility; this script only reflects /api/free-server/status. */
(function () {
    'use strict';
    var BTN_ID = 'free-server-fab';
    var eligible = null;
    var lastPath = null;

    function onDashboard() {
        return location.pathname === '/' || location.pathname === '';
    }

    function removeButton() {
        var el = document.getElementById(BTN_ID);
        if (el && el.parentNode) el.parentNode.removeChild(el);
    }

    function addButton() {
        if (document.getElementById(BTN_ID)) return;
        var a = document.createElement('a');
        a.id = BTN_ID;
        a.href = '/free-server';
        a.textContent = '+ Create Free Server';
        a.setAttribute('style', [
            'position:fixed',
            'right:max(16px,env(safe-area-inset-right))',
            'bottom:max(18px,env(safe-area-inset-bottom))',
            'z-index:9999',
            'padding:13px 20px',
            'border-radius:12px',
            'font:600 14px/1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
            'letter-spacing:.03em',
            'color:#fff',
            'text-decoration:none',
            'background:linear-gradient(135deg,#5b7cfa,#9b6bff)',
            'box-shadow:0 10px 30px -8px rgba(91,124,250,.85)'
        ].join(';'));
        document.body.appendChild(a);
    }

    function check() {
        fetch('/api/free-server/status', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
            .then(function (r) { return r.ok ? r.json() : { eligible: false }; })
            .then(function (d) {
                eligible = !!d.eligible;
                render();
            })
            .catch(function () { eligible = false; render(); });
    }

    function render() {
        if (eligible && onDashboard()) addButton();
        else removeButton();
    }

    // The panel is a single-page app: re-evaluate when the route changes.
    setInterval(function () {
        if (location.pathname !== lastPath) {
            lastPath = location.pathname;
            if (onDashboard()) check();
            else removeButton();
        } else if (eligible && onDashboard() && !document.getElementById(BTN_ID)) {
            addButton();
        }
    }, 700);
})();
