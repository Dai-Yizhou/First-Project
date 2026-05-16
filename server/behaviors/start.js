module.exports = {
    onLand(player, cell, context) {
        const bonus = context.config.startBonus || 200;
        player.money += bonus;
        return `你获得了 $${bonus} 起点奖励！`;
    }
};