import { LoginForm } from "@/components/auth/login-form";

interface LoginEntryViewProps {
  redirectTo: string;
}

/**
 * Vista Unificada de Autenticação — `/` e `/login` (DevEssent Platform V4.3).
 *
 * Renderiza o conteúdo do card de entrada (Estado B), revelado suavemente em
 * perspectiva 3D pelo `AuthShell` quando o usuário aciona "Entrar".
 */
export function LoginEntryView({ redirectTo }: LoginEntryViewProps) {
  return (
    <div className="space-y-7">
      <header className="space-y-3">
        <span
          aria-hidden="true"
          className="block h-[4px] w-10 rounded-full bg-[#8B4CF7] dark:bg-[#B788FF]"
        />
        <h1 className="font-display text-[2rem] sm:text-[2.25rem] font-bold tracking-[-0.03em] text-[#140C24] dark:text-white leading-[1.08]">
          Bem-vindo de volta.
        </h1>
        <p className="text-[14.5px] text-[#5B516E] dark:text-[#CFC5E6] leading-relaxed">
          Acesse sua conta e continue na DevEssent Platform.
        </p>
      </header>

      <LoginForm redirectTo={redirectTo} />
    </div>
  );
}
