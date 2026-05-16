const express = require('express');
const http = require('http');
const socketIO = require('socket.io');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIO(server);

app.use(express.static('public'));

// ------------------ 加载配置文件 ------------------
let config;
try {
    config = JSON.parse(fs.readFileSync('./public/config.json', 'utf-8'));
    console.log('[Log] config file loaded')
} catch (err) {
    console.warn('初始配置加载失败，使用默认值');
    config = {
        initialMoney: 1500,
        diceSides: 6,
        startBonus: 200,
        taxRate: 0.1,
        rentMultiplier: 1.0,
        upgradeRentFactor: 0.5,
        levelLimit: 3
    };
}

// ------------------ 加载棋盘 ------------------
let board;
try {
    board = JSON.parse(fs.readFileSync('./public/board.json', 'utf-8'));
    console.log('[Log] board loaded')
} catch (err) {
    console.warn('棋盘加载失败，使用默认棋盘');
    board = [];
    for (let i = 0; i < 12; i++) {
        board.push({
            id: i,
            name: `地块 ${i}`,
            type: i % 3 === 0 ? 'property' : i % 3 === 1 ? 'chance' : 'tax',
            price: 100 + i * 10,
            rent: 20 + i * 2,
            level: 0,
            upgradeCost: 80,
            owner: null,
        });
    }
}

// ------------------ 加载行为脚本 ------------------
const behaviorsDir = path.join(__dirname, 'server', 'behaviors');
let behaviors = {};
if (fs.existsSync(behaviorsDir)) {
    fs.readdirSync(behaviorsDir).forEach(file => {
        const type = path.basename(file, '.js');
        behaviors[type] = require(path.join(behaviorsDir, file));
    });
    console.log('[Log] behavior file loaded');
} else {
    console.warn('未找到行为目录，使用内置简单处理');
}

// ------------------ 游戏状态 ------------------
const players = {};

const lastRollTimes = new Map(); // socket.id -> timestamp

io.on('connection', (socket) => {
    // 创建玩家（使用 config 初始资金）
    console.log('[Game] new player:', socket.id);
    players[socket.id] = {
        id: socket.id,
        name: socket.id.substring(0,6),
        color: `hsl(${Math.random() * 360}, 70%, 50%)`,
        money: config.initialMoney || 1500,
        position: 0,
        properties: [],
    };
    sendSystemMessage(io, `玩家 ${players[socket.id].name || socket.id.substring(0,6)} 加入了游戏。`);

    // 发送当前状态
    socket.emit('currentPlayers', players);
    socket.emit('boardConfig', board);
    socket.emit('configData', config);   // 发送配置（可用来在客户端调整显示）
    socket.broadcast.emit('newPlayer', players[socket.id]);

    // ---------- 掷骰子 ----------
    socket.on('rollDice', () => {
        const player = players[socket.id];
        if (!player) return;

        // 冷却检查
        const now = Date.now();
        const lastTime = lastRollTimes.get(socket.id) || 0;
        const jailPenalty = player.jailCooldownEnd || 0;
        const effectiveLast = Math.max(lastTime, jailPenalty);
        const cooldown = config.diceCooldown || 3000;

        if (now - lastTime < cooldown) {
            const remain = Math.ceil((cooldown - (now - effectiveLast)) / 1000);
            socket.emit('diceError', { message: `请等待 ${Math.ceil((cooldown - (now - lastTime)) / 1000)} 秒后再掷骰` });
            return;
        }
        // 如果已超过监狱时间，清除标记（释放）
        if (player.jailCooldownEnd && now > player.jailCooldownEnd) {
            delete player.jailCooldownEnd;
        }
        
        lastRollTimes.set(socket.id, now);

        const sides = config.diceSides || 6;
        const steps = Math.floor(Math.random() * sides) + 1;
        player.position = (player.position + steps) % board.length;
        const currentCell = board[player.position];

        // 执行行为脚本（如果存在）
        let extraMessage = '';
        const behavior = behaviors[currentCell.type];
        if (behavior && typeof behavior.onLand === 'function') {
            extraMessage = behavior.onLand(player, currentCell, {
                socket,
                io,
                players,
                board,
                config,
            });
        } else {
            // 内置回退逻辑（与之前版本兼容）
            if (currentCell.type === 'property' && currentCell.owner === null) {
                extraMessage = ' 此地可购买。';
            } else if (currentCell.type === 'property' && currentCell.owner !== null) {
                if (currentCell.owner !== socket.id) {
                    player.money -= currentCell.rent;
                    extraMessage = ` 支付给 ${currentCell.owner} 租金 $${currentCell.rent}。`;
                } else {
                    extraMessage = ' 这是你自己的地。';
                }
            } else if (currentCell.type === 'tax') {
                player.money -= currentCell.rent;
                extraMessage = ` 缴纳税款 $${currentCell.rent}。`;
            } else if (currentCell.type === 'start') {
                player.money += config.startBonus || 200;
                extraMessage = ` 获得 $${config.startBonus || 200} 奖励！`;
            }
        }

        const message = `你掷出了 ${steps} 点，移动到了 ${currentCell.name}。${extraMessage}`;

        // 破产检查（必须在租金扣除之后）
        if (player.money < 0) {
            bankruptPlayer(socket);
            return; // 不再发送普通 diceResult
        }

        socket.emit('diceResult', {
            steps,
            position: player.position,
            cell: currentCell,
            message,
        });

        io.emit('stateUpdate', players);
        // 每次掷骰后广播最新棋盘（确保等级、所有者等已刷新）
        io.emit('boardUpdate', board);
    });

    // ---------- 购买地产 ----------
    socket.on('buyProperty', () => {
        const player = players[socket.id];
        if (!player) return;

        const cell = board[player.position];
        if (cell.type !== 'property' || cell.owner || player.money < cell.price) {
            socket.emit('buyResult', { success: false, message: '无法购买该地产。' });
            return;
        }

        player.money -= cell.price;
        cell.owner = socket.id;
        player.properties.push(cell.id);

        socket.emit('buyResult', { success: true, message: `成功购买 ${cell.name}！花费 $${cell.price}` });
        sendSystemMessage(io, `${player.name || socket.id.substring(0,6)} 购买了 ${cell.name}。`);
        io.emit('stateUpdate', players);
        io.emit('boardUpdate', board);
    });

    // ---------- 升级地产 ----------
    socket.on('upgradeProperty', () => {
        const player = players[socket.id];
        if (!player) return;

        const cell = board[player.position];
        if (cell.type !== 'property' || cell.owner !== socket.id) {
            socket.emit('upgradeResult', { success: false, message: '你只能升级自己的地产。' });
            return;
        }

        const cost = cell.upgradeCost || 100;
        if (player.money < cost) {
            socket.emit('upgradeResult', { success: false, message: '资金不足，无法升级。' });
            return;
        }

        if (cell.level >= config.levelLimit) {
            socket.emit('upgradeResult', { success: false, message: '已达到最大等级，无法继续升级。' });
            return;
        }

        player.money -= cost;
        cell.level = (cell.level || 0) + 1;
        cell.rent *= config.upgradeRentFactor + 1;

        socket.emit('upgradeResult', { success: true, message: `${cell.name} 升级至 Lv.${cell.level}！`, cell });
        sendSystemMessage(io, `${player.name || socket.id.substring(0,6)} 将 ${cell.name} 升级到了 Lv.${cell.level}。`);
        io.emit('stateUpdate', players);
        io.emit('boardUpdate', board);
    });

    // ---------- 玩家聊天消息 ----------
    socket.on('chatMessage', (data) => {
        const player = players[socket.id];
        if (!player) return;

        const content = data.content?.trim();
        if (!content || content.length > 200) return; // 简单过滤

        // 构建广播消息
        const message = {
            sender: {
                id: player.id,
                name: player.name || player.id.substring(0, 6),
                color: player.color,
            },
            content,
        };

        // 广播给所有玩家（包括自己）
        io.emit('chatMessage', message);
        console.log(`[Chat] ${message.sender.name}: ${message.content}`);
    });

    // ---------- 断开连接 ----------
    socket.on('disconnect', () => {
        console.log('[Game] player leave:', socket.id);
        const player = players[socket.id];
        if (player) {
            sendSystemMessage(io, `玩家 ${player.name || player.id.substring(0,6)} 离开了游戏。`);
            lastRollTimes.delete(socket.id);
        }
        delete players[socket.id];
        io.emit('playerDisconnected', socket.id);
    });
});

function bankruptPlayer(socket) {
    const player = players[socket.id];
    if (!player) return;

    // 释放该玩家所有地产
    player.properties.forEach(propId => {
        const cell = board[propId];
        if (cell) {
            cell.owner = null;
            cell.level = 0;   // 等级复位
            cell.rent = board[propId].rent;
        }
    });

    console.log('[Game] player bankrupt:', socket.id);
    // 通知该玩家破产
    socket.emit('bankrupt', { message: '你已破产！资产被清零，即将重新开始。' });

    // 从玩家列表中移除
    delete players[socket.id];
    lastRollTimes.delete(socket.id);

    // 通知其他玩家
    io.emit('playerDisconnected', socket.id);
    io.emit('boardUpdate', board);
    io.emit('stateUpdate', players);
    sendSystemMessage(io, `玩家 ${player.name || socket.id.substring(0,6)} 破产了！他的地产已被清空。`);

    // 断开连接（客户端收到 bankrupt 后会自行处理）
    // socket.disconnect(true);
}

function sendSystemMessage(io, text) {
    io.emit('systemMessage', { content: text });
}

// 定时广播（保持 UI 同步）
setInterval(() => {
    io.emit('stateUpdate', players);
}, 1000 / 20);

server.listen(3000, () => {
    console.log('[Log] server launched at http://localhost:3000');
});