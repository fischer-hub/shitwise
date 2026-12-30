import React, {useState} from 'react';
import {StyleSheet, View} from 'react-native';
import HomeScreen from './src/screens/HomeScreen';
import ShitListEntryScreen from './src/screens/ShitListEntryScreen';
import BillsScreen from './src/screens/BillsScreen';
import AddBillScreen from './src/screens/AddBillScreen';

type Route = {
  name: string;
  params?: any;
};

const App = () => {
  const [route, setRoute] = useState<Route>({
    name: 'Home',
  });

  const [, setHistory] = useState<Route[]>([]);

  const navigation = {
    navigate: (screen: string, params?: any) => {
      setHistory(previous => [...previous, route]);
      setRoute({name: screen, params});
    },
    goBack: () => {
      setHistory(previous => {
        setRoute(previous[previous.length - 1] ?? {name: 'Home'});
        return previous.slice(0, -1);
      });
    },
  };

  if (route.name === 'BillsScreen') {
    return <BillsScreen navigation={navigation} route={route} />;
  }
  if (route.name === 'AddBillScreen') {
    return <AddBillScreen navigation={navigation} route={route} />;
  }

  const currentShitListEntry =
    route.name === 'ShitListEntryScreen' ? route.params?.entry : undefined;

  return (
    <View style={styles.container}>
      <HomeScreen navigation={navigation} />
      {route.name === 'ShitListEntryScreen' && currentShitListEntry ? (
        <ShitListEntryScreen route={{params: {entry: currentShitListEntry}}} />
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
