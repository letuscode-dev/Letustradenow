import './purchase';

// Reuse the normal purchase UI and contract selection. Only the retry policy
// differs: an unconfirmed buy must not be sent a second time automatically.
window.Blockly.Blocks.odd_even_single_purchase = { ...window.Blockly.Blocks.purchase };
window.Blockly.JavaScript.javascriptGenerator.forBlock.odd_even_single_purchase = block =>
    `Bot.purchase('${block.getFieldValue('PURCHASE_LIST')}', true);\n`;
