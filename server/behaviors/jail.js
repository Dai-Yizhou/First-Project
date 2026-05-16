module.exports = {
    onLand(player, cell, context) {
        const { config } = context;
        const extraCooldown = config.jailCooldown || 30000;
        // 设置监狱解除时间（从现在起延长冷却）
        player.jailCooldownEnd = Date.now() + extraCooldown;
        return `你被关进了监狱！${extraCooldown/1000} 秒内无法掷骰，且你的地产暂停收租。`;
    }
};