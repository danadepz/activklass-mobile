import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRequireAuth } from '../../src/hooks/useRequireAuth';
import { useAuth } from '../../src/context/AuthContext';
import { useThemeColors } from '../../src/theme';

export default function StudentLayout() {
  // Every screen under /student needs a session; signing out from any of them
  // returns to the landing screen instead of leaving the tabs mounted.
  useRequireAuth();
  const { profile } = useAuth();
  const isTemp = Boolean(profile?.is_temp_password);

  // The bar takes colours as props, so it cannot follow the class-based
  // palette and stayed black the first time light mode was switched on.
  const c = useThemeColors();
  // A fixed height overrides the bar's own safe-area padding, so on an
  // edge-to-edge Android screen the system back/home/recents buttons were
  // drawn on top of the tab labels. Grow the bar by the inset instead.
  const insets = useSafeAreaInsets();

  const tabListener = {
    tabPress: (e: any) => {
      if (isTemp) {
        e.preventDefault();
      }
    },
  };

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: isTemp
          ? { display: 'none' }
          : {
              backgroundColor: c.surface,
              borderTopColor: c.hairline,
              height: 60 + insets.bottom,
              paddingBottom: 8 + insets.bottom,
              paddingTop: 8,
            },
        tabBarActiveTintColor: c.accentText,
        tabBarInactiveTintColor: c.inkMuted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="dashboard"
        listeners={tabListener}
        options={{
          title: 'Dashboard',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} size={20} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="classes"
        listeners={tabListener}
        options={{
          title: 'My Classes',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'book' : 'book-outline'} size={20} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="remediation"
        listeners={tabListener}
        options={{
          title: 'Remediation',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'sparkles' : 'sparkles-outline'} size={20} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        listeners={tabListener}
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'person' : 'person-outline'} size={20} color={color} />
          ),
        }}
      />

      {/* Reached from inside a tab, never from the bar itself. Without
          href: null expo-router gives every route under this directory its own
          tab, which is why the bar was showing "quiz-pla...", "quiz-fee..." and
          "class/[c..." squeezed in beside the four real ones. */}
      <Tabs.Screen name="notifications" options={{ href: null }} />
      {/* Full screen while sitting a quiz (tester report): no tab bar to tap
          away from it mid-attempt. The player gives its own way back. */}
      <Tabs.Screen name="quiz-player" options={{ href: null, tabBarStyle: { display: 'none' } }} />
      <Tabs.Screen name="quiz-feedback" options={{ href: null }} />
      <Tabs.Screen name="class/[classId]" options={{ href: null }} />
      <Tabs.Screen
        name="change-pass"
        options={{
          href: null,
          tabBarStyle: { display: 'none' },
        }}
      />
    </Tabs>
  );
}
