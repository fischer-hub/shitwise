import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import HomeScreen from './src/screens/HomeScreen';
import ShitListEntryScreen from './src/screens/ShitListEntryScreen';

type Route = {
  name: string;
  params?: any;
};

const App = () => {
  const [route, setRoute] = useState<Route>({
    name: 'Home',
  });

  const navigation = {
    navigate: (screen: string, params?: any) => setRoute({ name: screen, params }),
  };

  const currentShitListEntry =
    route.name === 'ShitListEntryScreen' ? route.params?.entry : undefined;

  return (
    <View style={styles.container}>
      <HomeScreen navigation={navigation} />
      {route.name === 'ShitListEntryScreen' && currentShitListEntry ? (
        <ShitListEntryScreen route={{ params: { entry: currentShitListEntry } }} />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});

export default App;
