function connectElgatoStreamDeckSocket(port, uuid, event, app, actionInfo) {
    const { action } = JSON.parse(actionInfo);
    const language = JSON.parse(app).application.language;
    const select = document.getElementById('displayMode');
    if (/^zh/i.test(language)) {
        const traditional = /HK|TW|Hant/i.test(language);
        document.documentElement.lang = traditional ? 'zh-Hant' : 'zh-Hans';
        document.getElementById('modeLabel').textContent = traditional ? '所有按鍵的座標顯示' : '所有按键的坐标显示';
        select.options[0].textContent = traditional ? '映射後的座標' : '映射后的坐标';
        select.options[1].textContent = traditional ? '真實座標（裝置原始座標）' : '真实坐标（设备原始坐标）';
    }

    const socket = new WebSocket('ws://127.0.0.1:' + port);
    const sendToPlugin = payload => socket.send(JSON.stringify({
        event: 'sendToPlugin', action, context: uuid, payload,
    }));
    socket.onopen = () => {
        socket.send(JSON.stringify({ event, uuid }));
        sendToPlugin({});
    };
    socket.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.event !== 'sendToPropertyInspector') return;
        const mode = message.payload?.displayMode;
        if (mode !== 'raw' && mode !== 'mapped') return;
        select.value = mode;
        select.disabled = false;
    };
    socket.onclose = () => { select.disabled = true; };
    select.onchange = () => sendToPlugin({ displayMode: select.value });
}

const connectSocket = connectElgatoStreamDeckSocket;
