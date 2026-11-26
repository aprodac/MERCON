/**
 * <CompanyGate> wraps each app's root, above <AuthProvider>.
 *
 * Builds with one fixed server: renders the app straight away (nothing changes).
 * Company-code builds: restores the saved company before anything talks to a server,
 * or shows the company code screen first. useCompany() lets the sign-in screen show
 * which company this is and offer "Change company".
 */
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { USES_COMPANY_CODE } from './api';
import { forgetCompany, loadSavedCompany, saveCompany, type Company } from './company';
import { queryClient } from './query-client';
import CompanyCodeScreen from '../screens/CompanyCodeScreen';

interface CompanyCtx {
  company: Company;
  /** Sign out and forget this company; the code screen comes back. */
  changeCompany: () => Promise<void>;
}

const Ctx = createContext<CompanyCtx | null>(null);

/** The chosen company in company-code builds; null in builds with one fixed server. */
export const useCompany = () => useContext(Ctx);

export function CompanyGate({ children }: { children: React.ReactNode }) {
  if (!USES_COMPANY_CODE) return <>{children}</>;
  return <CodeGate>{children}</CodeGate>;
}

function CodeGate({ children }: { children: React.ReactNode }) {
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    loadSavedCompany().then((c) => {
      if (!alive) return;
      setCompany(c);
      setLoading(false);
      if (!c) SplashScreen.hideAsync().catch(() => {});
    });
    return () => { alive = false; };
  }, []);

  const choose = useCallback(async (c: Company) => {
    await saveCompany(c);
    queryClient.clear();
    setCompany(c);
  }, []);

  const changeCompany = useCallback(async () => {
    await forgetCompany();
    queryClient.clear();
    setCompany(null);
  }, []);

  if (loading) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' }}><ActivityIndicator /></View>;
  }
  if (!company) return <CompanyCodeScreen onChosen={choose} />;
  // key: a new company starts the app tree (sign-in state, caches) from scratch.
  return <Ctx.Provider value={{ company, changeCompany }}><React.Fragment key={company.code}>{children}</React.Fragment></Ctx.Provider>;
}
