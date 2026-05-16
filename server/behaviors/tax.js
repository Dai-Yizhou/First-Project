module.exports = {
    onLand(player, cell, context) {
        const tax = cell.rent || 50;
        player.money -= tax;
        return `你缴纳了税款 $${tax}。`;
    }
};