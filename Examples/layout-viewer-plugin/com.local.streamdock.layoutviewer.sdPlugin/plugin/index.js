const { Plugins, Actions } = require('./utils/plugin');
const keyMap = require('./keymap.json');

const plugin = new Plugins();
const models = [
    'KB8IN11', 'A3502A', 'KB2', 'XLMini', 'K1Pro',
    'K992', 'CX61', 'CreatePro', 'AKP815', 'XEra', 'TS183',
    'M18', 'N3', 'N4Pro', 'N4', 'N1', 'XL', '293S', '293', 'L3', 'K1', 'M3',
];
const aliases = { L3: 'M3', CreatePro: 'CX61', XEra: 'AKP815', TS183: 'AKP815' };
const devices = new Map();
const positions = new Map();
let displayMode;

function updateTitle(context, { device, row, column }) {
    const model = devices.get(device);
    const mapped = displayMode === 'raw' ? undefined : keyMap[model]?.[`${column},${row}`];
    const [displayColumn, displayRow] = mapped ?? [column, row];
    plugin.setTitle(context, `R${displayRow} C${displayColumn}`);
}

function syncDisplayMode(mode) {
    displayMode = mode === 'raw' ? 'raw' : 'mapped';
    for (const [context, position] of positions) updateTitle(context, position);
    if (Actions.currentContext) plugin.sendToPropertyInspector({ displayMode });
}

plugin.didReceiveGlobalSettings = ({ payload }) => {
    syncDisplayMode(payload.settings?.displayMode);
};

function registerDevice(device, { name } = {}) {
    const deviceName = `${typeof name === 'string' ? name : ''} ${device ?? ''}`
        .replace(/[^a-z0-9]/gi, '').toLowerCase();
    const model = models.find(candidate => deviceName.includes(candidate.toLowerCase()));
    devices.set(device, aliases[model] ?? model);
}

for (const info of JSON.parse(process.argv[9]).devices ?? []) {
    registerDevice(info.id, info);
}

plugin.deviceDidConnect = ({ device, deviceInfo }) => {
    registerDevice(device, deviceInfo);
    for (const [context, position] of positions) {
        if (position.device === device) updateTitle(context, position);
    }
};

plugin.deviceDidDisconnect = ({ device }) => devices.delete(device);

plugin.position = new Actions({
    _propertyInspectorDidAppear() {
        if (displayMode !== undefined) plugin.sendToPropertyInspector({ displayMode });
    },
    sendToPlugin({ payload }) {
        const mode = payload?.displayMode;
        if (displayMode === undefined) return;
        if ((mode === 'raw' || mode === 'mapped') && mode !== displayMode) {
            plugin.setGlobalSettings({ ...Plugins.globalSettings, displayMode: mode });
            syncDisplayMode(mode);
        } else {
            plugin.sendToPropertyInspector({ displayMode });
        }
    },
    _willAppear({ context, device, payload }) {
        const { row, column } = payload?.coordinates ?? {};
        const hasPosition = Number.isInteger(row) && row >= 0
            && Number.isInteger(column) && column >= 0;

        if (!hasPosition) {
            positions.delete(context);
            plugin.setTitle(context, 'R– C–');
            return;
        }

        const position = { device, row, column };
        positions.set(context, position);
        updateTitle(context, position);
    },
    _willDisappear({ context }) {
        positions.delete(context);
    },
});
