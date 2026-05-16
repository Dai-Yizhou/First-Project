module.exports = {
    onLand(player, cell, context) {
        const bonus = Math.floor(Math.random() * 100) - 50; // -50 到 +50
        player.money += bonus;
        return ` 随机事件：资金 ${bonus >= 0 ? '+' : ''}$${bonus}。`;
    }
};