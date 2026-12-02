// Inline keyboard builders for bot menus.
import { InlineKeyboard } from 'grammy';

export function mainMenuKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('📚 My Challenges', 'menu_my_challenges')
    .text('➕ Create Challenge', 'menu_create_challenge')
    .row()
    .text('🔍 Browse Challenges', 'menu_browse_challenges')
    .text('📖 Log Reading', 'menu_log_reading')
    .row()
    .text('💰 My Balances', 'menu_my_balances');
}

export function cancelKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text('❌ Cancel', 'flow_cancel');
}

export function backToMenuKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text('🔙 Back to Menu', 'menu_main');
}
