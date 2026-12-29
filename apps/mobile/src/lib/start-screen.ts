import { keptChoice } from '@/lib/kept-choice';
import { START_SCREENS, type StartScreen } from '@/lib/settings-view';

export const startScreen = keptChoice<StartScreen>('start-screen', START_SCREENS, 'chat');
export const useStartScreen = startScreen.useChoice;
