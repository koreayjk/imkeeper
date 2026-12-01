import { registerRootComponent } from 'expo';

// 장소 알림 작업은 앱이 백그라운드에서 깨어날 때도 먼저 등록돼 있어야 함
import './src/places';
import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
registerRootComponent(App);
