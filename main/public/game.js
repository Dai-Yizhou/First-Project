const socket = io();

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// ------------------ 游戏状态 ------------------
let myPlayer = null;
let otherPlayers = {};
let board = [];
let totalCells = 0;
let config = {};

// ------------------ UI 元素 ------------------
const moneyDisplay = document.getElementById('moneyDisplay');
const propertiesDisplay = document.getElementById('propertiesDisplay');
const idDisplay = document.getElementById('idDisplay')
const buyBtn = document.getElementById('buyBtn');
const upgradeBtn = document.getElementById('upgradeBtn');
const upgradeCostDisplay = document.getElementById('upgradeCostDisplay');

const cellInfoPanel = document.getElementById('cellInfoPanel');
const cellName = document.getElementById('cellName');
const cellType = document.getElementById('cellType');
const cellPrice = document.getElementById('cellPrice');
const cellRent = document.getElementById('cellRent');
const cellOwner = document.getElementById('cellOwner');
const cellLevel = document.getElementById('cellLevel');

const chatMessages = document.getElementById('chatMessages');
const chatInput = document.getElementById('chatInput');
const sendChatBtn = document.getElementById('sendChatBtn');

// ------------------ 棋盘绘制函数 ------------------
function getCellPosition(index) {
    if (totalCells === 0) return { x: 0, y: 0 };
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    const radius = Math.min(canvas.width, canvas.height) * 0.35;
    const angle = (index / totalCells) * Math.PI * 2 - Math.PI / 2;
    return {
        x: centerX + Math.cos(angle) * radius,
        y: centerY + Math.sin(angle) * radius,
        angle,
    };
}

function getCellColor(type) {
    const colors = {
        start: '#90caf9',
        property: '#a5d6a7',
        tax: '#ef9a9a',
        chance: '#fff9c4',
        fate: '#ffcc80',
        jail: '#bdbdbd',
        transport: '#ce93d8',
    };
    return colors[type] || '#eeeeee';
}

function drawBoard() {
    for (let i = 0; i < totalCells; i++) {
        const cell = board[i];
        if (!cell) continue;
        const { x, y, angle } = getCellPosition(i);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle + Math.PI / 2);
        ctx.fillStyle = getCellColor(cell.type);
        ctx.fillRect(-22, -22, 44, 44);
        ctx.strokeStyle = '#333';
        ctx.strokeRect(-22, -22, 44, 44);
        ctx.restore();

        ctx.fillStyle = '#000';
        ctx.font = '11px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cell.name, x, y);

        // 显示等级
        if (cell.level > 0) {
            ctx.fillStyle = '#d32f2f';
            ctx.font = 'bold 10px Arial';
            ctx.textAlign = 'right';
            ctx.textBaseline = 'top';
            ctx.fillText(`Lv${cell.level}`, x + 14, y - 20);
        }

        // 所有者标记
        if (cell.owner) {
            ctx.fillStyle = 'gold';
            ctx.beginPath();
            ctx.arc(x + 8, y - 10, 5, 0, Math.PI * 2);
            ctx.fill();
        }
    }
}

function highlightCell(position, color) {
    if (position === undefined || position === null || totalCells === 0) return;
    const { x, y } = getCellPosition(position);
    ctx.beginPath();
    ctx.arc(x, y, 26, 0, Math.PI * 2);
    ctx.strokeStyle = color || 'gold';
    ctx.lineWidth = 3;
    ctx.stroke();
}

function drawPlayer(player) {
    if (!player || player.position === undefined || totalCells === 0) return;
    const { x, y } = getCellPosition(player.position);
    ctx.beginPath();
    ctx.arc(x, y, 15, 0, Math.PI * 2);
    ctx.fillStyle = player.color;
    ctx.fill();
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;
    ctx.stroke();
}

// ------------------ 网络事件 ------------------
socket.on('configData', (cfg) => {
    config = cfg;
});

socket.on('boardConfig', (serverBoard) => {
    board = serverBoard;
    totalCells = board.length;
});

socket.on('boardUpdate', (updatedBoard) => {
    board = updatedBoard;
    totalCells = board.length;
});

socket.on('currentPlayers', (players) => {
    myPlayer = players[socket.id];
    for (let id in players) {
        if (id !== socket.id) otherPlayers[id] = players[id];
    }
    idDisplay.textContent = myPlayer.id;
    updateHUD();
});

socket.on('newPlayer', (playerInfo) => {
    otherPlayers[playerInfo.id] = playerInfo;
});

socket.on('playerDisconnected', (id) => {
    delete otherPlayers[id];
});

socket.on('stateUpdate', (players) => {
    for (let id in players) {
        if (id === socket.id) myPlayer = players[id];
        else otherPlayers[id] = players[id];
    }
    updateHUD();
});

socket.on('diceResult', (data) => {
    if (myPlayer) myPlayer.position = data.position;
    addChatMessage('system', data.message);

    const cell = data.cell;
    // 购买按钮：无主人时显示
    if (cell && cell.type === 'property' && !cell.owner) {
        buyBtn.style.display = 'block';
    } else {
        buyBtn.style.display = 'none';
    }

    // 升级按钮：是自己的地且钱够时显示
    if (cell && cell.type === 'property' && cell.owner === socket.id && myPlayer) {
        const cost = cell.upgradeCost || 100;
        upgradeCostDisplay.textContent = `$${cost}`;
        upgradeBtn.style.display = myPlayer.money >= cost ? 'block' : 'none';
    } else {
        upgradeBtn.style.display = 'none';
    }

    updateHUD();
});

socket.on('buyResult', (result) => {
    addChatMessage('system', result.message);
    if (result.success) {
        buyBtn.style.display = 'none';
        updateHUD();
    }
});

socket.on('upgradeResult', (result) => {
    addChatMessage('system', result.message);
    if (result.success) {
        upgradeBtn.style.display = 'none';
        updateHUD();
    }
});

socket.on('diceError', (data) => {
    addChatMessage('system', data.message);
});

socket.on('bankrupt', (data) => {
    addChatMessage('system', data.message);
    // 简单处理：刷新页面重新开始
    location.reload();
});

// ------------------ UI 更新 ------------------
function updateHUD() {
    if (!myPlayer) return;
    moneyDisplay.textContent = myPlayer.money !== undefined ? myPlayer.money : '?';
    if (myPlayer.properties && myPlayer.properties.length) {
        propertiesDisplay.textContent = myPlayer.properties
            .map(id => board[id]?.name || id)
            .join(', ');
    } else {
        propertiesDisplay.textContent = '无';
    }
}

// ------------------ 鼠标悬停信息面板 ------------------
canvas.addEventListener('mousemove', (e) => {
    if (totalCells === 0) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let found = -1;
    for (let i = 0; i < totalCells; i++) {
        const { x, y } = getCellPosition(i);
        if (Math.hypot(mx - x, my - y) < 25) {
            found = i;
            break;
        }
    }
    if (found >= 0 && board[found]) {
        const cell = board[found];
        cellName.textContent = cell.name;
        cellType.textContent = cell.type;
        cellPrice.textContent = cell.price ? `$${cell.price}` : '-';
        const baseRent = cell.rent || 0;
        const level = cell.level || 0;
        const factor = config.upgradeRentFactor || 0.5;
        const actualRent = Math.floor(baseRent * (1 + level * factor));
        cellRent.textContent = `$${actualRent}`;
        cellOwner.textContent = cell.owner ? `${cell.owner.substring(0, 6)}...` : '无';
        cellLevel.textContent = cell.level;
        cellInfoPanel.style.display = 'block';
    } else {
        cellInfoPanel.style.display = 'none';
    }
});

// ------------------ 聊天框 -------------------
/**
 * 添加一条消息到聊天框
 * @param {string} type - 'system' | 'global' | 'notice'
 * @param {string} content - 消息文本
 * @param {string|null} senderName - 发送者名字（仅 global 需要）
 * @param {string|null} senderColor - 发送者颜色（仅 global 需要）
 */
function addChatMessage(type, content, senderName = null, senderColor = null) {
    const msgDiv = document.createElement('div');
    msgDiv.className = type + '-msg'; // 对应 CSS 类

    if (type === 'global' && senderName) {
        // 世界频道消息： [玩家名]: 内容
        const nameSpan = document.createElement('span');
        nameSpan.className = 'player-name';
        nameSpan.textContent = senderName + ': ';
        nameSpan.style.color = senderColor || '#81c784';
        msgDiv.appendChild(nameSpan);
        msgDiv.appendChild(document.createTextNode(content));
    } else if (type === 'system') {
        // 系统消息：直接显示内容（如 "玩家 xxx 购买了地块"）
        msgDiv.textContent = content;
    } else if (type === 'notice') {
        // 提示消息（如冷却、错误）
        msgDiv.textContent = content;
    }

    chatMessages.appendChild(msgDiv);
    // 自动滚动到底部
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function sendChatMessage() {
    const content = chatInput.value.trim();
    if (!content) return;

    socket.emit('chatMessage', { content });
    chatInput.value = '';
}

// 发送按钮点击
sendChatBtn.addEventListener('click', sendChatMessage);

// Ctrl/Cmd+Enter 发送
chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        sendChatMessage();
    }
});

// 监听世界聊天消息（来自服务器广播）
socket.on('chatMessage', (data) => {
    // data: { sender: { id, name, color }, content }
    addChatMessage('global', data.content, data.sender?.name || 'Unknown', data.sender?.color);
});

// 监听系统公告（服务器触发的事件）
socket.on('systemMessage', (data) => {
    addChatMessage('system', data.content);
});

socket.on('rentReceived', (data) => {
    addChatMessage('system', `你的地产「${data.property}」收到了来自 ${data.fromPlayer} 的租金 $${data.amount}。`);
});

// ------------------ 按钮事件 ------------------
document.getElementById('rollDiceBtn').addEventListener('click', () => {
    socket.emit('rollDice');
});

buyBtn.addEventListener('click', () => {
    socket.emit('buyProperty');
});

upgradeBtn.addEventListener('click', () => {
    socket.emit('upgradeProperty');
});

// ------------------ 游戏循环 ------------------
function gameLoop() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawBoard();
    if (myPlayer) {
        highlightCell(myPlayer.position, myPlayer.color);
    }
    if (myPlayer) drawPlayer(myPlayer);
    for (let id in otherPlayers) {
        drawPlayer(otherPlayers[id]);
    }
    requestAnimationFrame(gameLoop);
}
gameLoop();
