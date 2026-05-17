module.exports = {
    onLand(player, cell, context) {
        const { socket, config, players, io } = context;
        if (!cell.owner) {
            return ' 此地可购买。';
        } else if (cell.owner !== socket.id) {
            const owner = players[cell.owner];
            const baseRent = cell.rent || 0;
            const level = cell.level || 0;
            const factor = config.upgradeRentFactor || 0.5;
            const actualRent = Math.floor(baseRent * (1 + level * factor));

            if (owner && owner.jailCooldownEnd && Date.now() < owner.jailCooldownEnd) {
                return ' 地主正在监狱中，你无需支付租金。';
            }
            
            player.money -= actualRent;
            if (owner) {
                owner.money += actualRent;
                // 向主人发送提醒（若在线）
                io.to(cell.owner).emit('rentReceived', {
                    amount: actualRent,
                    fromPlayer: player.name || socket.id.substring(0,6),
                    property: cell.name
                });
            }
            
            return ` 支付给 ${owner.name} 租金 $${actualRent} (Lv.${level})。`;
        } else {
            return ' 这是你自己的地。';
        }
    }
};