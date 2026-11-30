import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Lock, Mail, Phone, ShieldCheck, User } from 'lucide-react';
import { useAppStore } from '../hooks/useAppStore';
import { resolveEventIdentity } from '../utils/eventBranding';

export const PRIVACY_NOTICE_VERSION = 'v1-2026-11';
import { authService } from '../services/authService';
import { maskBrazilianPhoneInput, validateBrazilianPhone } from '../utils/formatters';

export const LoginPage: React.FC = () => {
  const { loginDemo, eventSettings, startups } = useAppStore();
  const identity = resolveEventIdentity(eventSettings, startups);
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const res = await loginDemo(email, password);
    setLoading(false);
    if (res.ok) {
      navigate('/app/dashboard');
    }
  };

  return (
    <div className="w-full max-w-md mx-auto px-4 py-6 sm:py-12 pb-12">
      <div className="tutu-card p-5 sm:p-8 space-y-6">
        <div className="space-y-2 text-center">
          <span className="inline-block px-3 py-1 rounded-full bg-tutu-secondary text-tutu-highlight text-xs font-bold uppercase tracking-wider">
            {identity.eventWithOrganization}
          </span>
          <h1 className="font-display font-bold heading-fluid-lg text-tutu-light">
            Entrar na Plataforma
          </h1>
          <p className="body-fluid text-tutu-muted">
            Acesse sua conta para ver suas missões, pontos e posição no ranking.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="login-email"
              className="block text-sm font-semibold text-tutu-light mb-1.5"
            >
              Seu e-mail
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-tutu-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-email"
                type="email"
                inputMode="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input-tutu pl-10"
                placeholder="seu.email@exemplo.com"
              />
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="login-password"
                className="block text-sm font-semibold text-tutu-light"
              >
                Senha
              </label>
              <Link to="/recuperar-senha" className="min-h-[36px] inline-flex items-center text-sm font-semibold text-tutu-highlight hover:underline">
                Esqueceu a senha?
              </Link>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-tutu-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Digite sua senha"
                className="input-tutu pl-10 pr-12"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 rounded-xl flex items-center justify-center text-tutu-muted hover:text-tutu-highlight transition-colors"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="min-h-[52px] w-full py-3.5 px-4 btn-tutu-lime text-base font-bold flex items-center justify-center gap-2"
          >
            <span>{loading ? 'Entrando...' : 'Entrar no Desafio'}</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </form>

        <div className="pt-4 border-t border-[#E4E6F5] text-center space-y-3 text-sm sm:text-base">
          <p className="text-tutu-muted">
            Ainda não tem conta?{' '}
            <Link to="/cadastro" className="text-tutu-highlight font-bold hover:underline inline-flex items-center min-h-[44px]">
              Criar cadastro gratuito
            </Link>
          </p>

          <div className="pt-2 border-t border-[#E4E6F5] flex justify-center">
            <Link
              to="/admin/login"
              className="min-h-[44px] inline-flex items-center gap-1.5 text-sm text-tutu-muted hover:text-tutu-light transition-colors px-3 rounded-xl"
            >
              <ShieldCheck className="w-4 h-4 text-tutu-lime shrink-0" />
              <span>Acesso administrativo</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export const RegisterPage: React.FC = () => {
  const { registerDemo, notify, eventSettings, startups } = useAppStore();
  const identity = resolveEventIdentity(eventSettings, startups);
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const phoneValidation = validateBrazilianPhone(phone);
    if (!phoneValidation.valid) {
      const msg = phoneValidation.error || 'Informe um telefone ou WhatsApp brasileiro válido com DDD.';
      setFormError(msg);
      notify('Telefone inválido', msg, 'error');
      return;
    }
    if (password !== confirmPassword) {
      const msg = 'As duas senhas digitadas precisam ser iguais.';
      setFormError(msg);
      notify('Senhas divergentes', msg, 'error');
      return;
    }
    if (!acceptedTerms) {
      const msg =
        'Declare ciência do Aviso de Privacidade marcando a caixa de seleção antes de concluir o cadastro.';
      setFormError(msg);
      notify('Aviso de Privacidade obrigatório', msg, 'error');
      return;
    }

    const res = await registerDemo({
      name,
      email,
      phone: phoneValidation.normalized,
      password,
      acceptedTerms,
      privacyNoticeAccepted: acceptedTerms,
      privacyNoticeVersion: PRIVACY_NOTICE_VERSION,
    });
    if (res.ok) {
      navigate('/app/dashboard');
    } else if (res.error) {
      setFormError(res.error);
    }
  };

  return (
    <div className="w-full max-w-lg mx-auto px-4 py-6 sm:py-10 pb-12">
      <div className="tutu-card p-5 sm:p-8 space-y-6">
        <div className="space-y-2">
          <span className="inline-block px-3 py-1 rounded-full bg-tutu-secondary text-tutu-highlight text-xs font-bold uppercase tracking-wider">
            {identity.eventWithOrganization}
          </span>
          <h1 className="font-display font-bold heading-fluid-lg text-tutu-light">
            Criar Cadastro
          </h1>
          <p className="body-fluid text-tutu-muted">
            {identity.displayDates
              ? `Preencha seus dados abaixo para participar do ${identity.eventName} (${identity.displayDates}).`
              : `Preencha seus dados abaixo para participar do ${identity.eventName}.`}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="p-4 alert-danger text-sm sm:text-base leading-relaxed font-medium">
              {formError}
            </div>
          )}

          <div>
            <label
              htmlFor="register-name"
              className="block text-xs font-semibold uppercase tracking-wider text-tutu-muted mb-1.5"
            >
              Nome Completo
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-tutu-muted/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="register-name"
                type="text"
                required
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Marina Costa"
                className="input-tutu pl-10"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="register-email"
              className="block text-xs font-semibold uppercase tracking-wider text-tutu-muted mb-1.5"
            >
              E-mail
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-tutu-muted/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="register-email"
                type="email"
                inputMode="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="voce@exemplo.com.br"
                className="input-tutu pl-10"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="register-phone"
              className="block text-xs font-semibold uppercase tracking-wider text-tutu-muted mb-1.5"
            >
              Telefone / WhatsApp
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-tutu-muted/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="register-phone"
                type="tel"
                inputMode="tel"
                required
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(maskBrazilianPhoneInput(e.target.value))}
                placeholder="(61) 99999-9999"
                className="input-tutu pl-10"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="register-password"
                className="block text-xs font-semibold uppercase tracking-wider text-tutu-muted mb-1.5"
              >
                Senha
              </label>
              <div className="relative">
                <input
                  id="register-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="input-tutu pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center text-tutu-muted hover:text-tutu-lime transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div>
              <label
                htmlFor="register-confirm-password"
                className="block text-xs font-semibold uppercase tracking-wider text-tutu-muted mb-1.5"
              >
                Confirmação de Senha
              </label>
              <div className="relative">
                <input
                  id="register-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repita a senha"
                  className="input-tutu pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={showConfirmPassword ? 'Ocultar confirmação de senha' : 'Mostrar confirmação de senha'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center text-tutu-muted hover:text-tutu-lime transition-colors"
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <label className="flex items-start gap-3 p-4 rounded-2xl bg-[#FAF9FF] border-2 border-[#D2CEFA] cursor-pointer text-sm sm:text-base text-tutu-light">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="mt-1 accent-tutu-lime w-5 h-5 rounded shrink-0"
            />
            <span className="leading-relaxed">
              Declaro que li e estou ciente do{' '}
              <a
                href="#/privacidade"
                target="_blank"
                rel="noopener noreferrer"
                className="text-tutu-highlight font-bold underline"
              >
                Aviso de Privacidade
              </a>
              , que explica como meus dados pessoais são tratados na plataforma.{' '}
              <span className="block text-sm text-tutu-muted mt-1.5">
                Consulte também os{' '}
                <a
                  href="#/termos"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-tutu-highlight font-semibold underline"
                >
                  Termos de Uso
                </a>{' '}
                (abre em nova aba sem perder o preenchimento).
              </span>
            </span>
          </label>

          <button
            type="submit"
            className="min-h-[52px] w-full py-3.5 px-4 btn-tutu-lime text-base font-bold flex items-center justify-center gap-2"
          >
            <span>Concluir Cadastro e Acessar</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </form>

        <p className="text-sm text-center text-tutu-muted">
          Já possui cadastro?{' '}
          <Link to="/login" className="text-tutu-highlight font-bold hover:underline inline-flex items-center min-h-[44px]">
            Fazer login
          </Link>
        </p>
      </div>
    </div>
  );
};

export const PasswordRecoveryPage: React.FC = () => {
  const { notify } = useAppStore();
  const [email, setEmail] = useState('');
  const [sentMessage, setSentMessage] = useState('');

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authService.requestPasswordResetDemo(email);
    setSentMessage(res.message);
    notify('Recuperação Solicitada', res.message, 'info');
  };

  return (
    <div className="w-full max-w-md mx-auto px-3 sm:px-4 py-6 sm:py-12">
      <div className="tutu-card p-5 sm:p-8 space-y-6">
        <div className="w-12 h-12 rounded-2xl bg-tutu-blue/30 border border-tutu-blue flex items-center justify-center text-tutu-lime">
          <KeyRound className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="font-display font-bold text-2xl text-tutu-light">Recuperar Senha</h1>
          <p className="text-xs text-tutu-light/75 leading-relaxed">
            Informe seu e-mail cadastrado para receber o link de redefinição.
          </p>
        </div>

        {sentMessage ? (
          <div className="p-4 rounded-xl bg-tutu-secondary/30 border border-tutu-lime space-y-3">
            <div className="flex items-center gap-2 text-tutu-lime font-bold text-sm">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Solicitação Processada</span>
            </div>
            <p className="text-xs text-tutu-light/90 break-words">{sentMessage}</p>
            <Link to="/login" className="inline-block text-xs font-bold text-tutu-lime underline py-1">
              Voltar para o Login
            </Link>
          </div>
        ) : (
          <form onSubmit={handleReset} className="space-y-4">
            <div>
              <label
                htmlFor="recovery-email"
                className="block text-xs font-semibold uppercase tracking-wider text-tutu-light/80 mb-1.5"
              >
                E-mail Cadastrado
              </label>
              <input
                id="recovery-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu.email@exemplo.br"
                className="input-tutu text-sm"
              />
            </div>
            <button
              type="submit"
              className="min-h-[48px] w-full py-3 px-4 btn-tutu-primary text-sm"
            >
              Enviar Instruções
            </button>
          </form>
        )}

        <div className="text-center">
          <Link to="/login" className="text-xs text-tutu-light/75 hover:text-tutu-lime inline-block py-1">
            ← Voltar para a tela de login
          </Link>
        </div>
      </div>
    </div>
  );
};

export const TermsOfUsePage: React.FC = () => {
  const { eventSettings, startups } = useAppStore();
  const identity = resolveEventIdentity(eventSettings, startups);

  return (
    <div className="w-full max-w-4xl mx-auto px-3 sm:px-4 py-6 sm:py-12">
      <div className="tutu-card p-5 sm:p-10 space-y-6">
        <div className="flex items-start sm:items-center gap-3">
          <ShieldCheck className="w-7 h-7 text-tutu-lime shrink-0 mt-1 sm:mt-0" />
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-tutu-light">
            Termos de Uso — {identity.eventName}
          </h1>
        </div>
        <div className="space-y-4 text-base text-tutu-light leading-relaxed">
          <p>
            <strong>1. Objeto da Plataforma:</strong> O {identity.eventName} é uma experiência gamificada voltada ao engajamento dos participantes, promovida pela {identity.organizationName}.
          </p>
          <p>
            <strong>2. Participação e Pontuação:</strong> Os pontos acumulados decorrem exclusivamente da realização das missões oficiais configuradas para o evento junto às organizações participantes ({identity.activeOrganizationsListLabel}).
          </p>
          <p>
            <strong>3. Ausência de Sorteio Automático e Condição de Premiação:</strong> Esta plataforma não realiza sorteios automáticos ou jogos de azar. Eventuais reconhecimentos ou premiações dependem de autorização formal da organização e validação jurídica prévia.
          </p>
          <p>
            <strong>4. Conduta do Participante:</strong> É vedado o envio de evidências fraudulentas ou compartilhamento indevido de validações, sujeito à revisão pela fila de moderação administrativa.
          </p>
        </div>
        <div className="pt-4">
          <Link
            to="/cadastro"
            className="min-h-[44px] px-5 py-2.5 rounded-xl btn-tutu-primary text-xs inline-flex items-center justify-center"
          >
            Voltar para o Cadastro
          </Link>
        </div>
      </div>
    </div>
  );
};

export const PrivacyPolicyPage: React.FC = () => (
  <div className="w-full max-w-4xl mx-auto px-3 sm:px-4 py-6 sm:py-12">
    <div className="tutu-card p-5 sm:p-10 space-y-6">
      <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
        <div className="flex items-start sm:items-center gap-3">
          <ShieldCheck className="w-7 h-7 text-tutu-lime shrink-0 mt-1 sm:mt-0" />
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-tutu-light">
            Aviso de Privacidade e Proteção de Dados
          </h1>
        </div>
        <span className="px-2.5 py-1 rounded-lg bg-tutu-secondary text-tutu-muted text-xs font-mono">
          Versão {PRIVACY_NOTICE_VERSION}
        </span>
      </div>
      <div className="space-y-4 text-sm text-tutu-light/85 leading-relaxed">
        <p>
          <strong>1. Minimização de Dados no Ranking Público:</strong> Em conformidade com as boas práticas de privacidade, o Ranking Geral exibe exclusivamente a posição, o nome ou apelido configurado pelo usuário, a pontuação e missões concluídas. E-mails, telefones ou documentos pessoais jamais são exibidos publicamente.
        </p>
        <p>
          <strong>2. Controle pelo Participante:</strong> Na tela de Perfil, o participante pode gerenciar a qualquer momento suas preferências de exibição de apelido, notificações de atividades e compartilhamento de interesses com as startups expositoras.
        </p>
        <p>
          <strong>3. Persistência e Segurança:</strong> Os dados são armazenados de forma segura no banco SQLite com controle de acesso baseado em papéis (RBAC) e senhas protegidas por hash criptográfico.
        </p>
        <p>
          <strong>4. Evidências de Missões (Validação Interna — LGPD, Art. 7º, V):</strong> Fotos ou documentos enviados para comprovação de missões obrigatórias são armazenados em diretório privado, acessíveis exclusivamente pelo próprio participante e pela equipe administrativa para fins estritos de validação de participação e pontuação, sem publicação automática.
        </p>
        <p>
          <strong>5. Autorização Opcional de Divulgação Pública de Imagem (LGPD, Art. 7º, I):</strong> Qualquer utilização promocional ou institucional de imagens depende de autorização específica, opcional e inequívoca registrada pelo participante na tela de Perfil, podendo ser revogada a qualquer momento sem prejuízo à participação, ao envio de evidências ou à pontuação no evento.
        </p>
        <p>
          <strong>6. Retenção e Exclusão Pós-Evento:</strong> Os registros de pontuação e validações são mantidos pelo prazo estritamente necessário à auditoria, prestação de contas e premiação do evento, sendo eliminados ou anonimizados após o encerramento do prazo operacional e legal aplicável.
        </p>
      </div>
      <div className="pt-4">
        <Link
          to="/cadastro"
          className="min-h-[44px] px-5 py-2.5 rounded-xl btn-tutu-primary text-xs inline-flex items-center justify-center"
        >
          Voltar para o Cadastro
        </Link>
      </div>
    </div>
  </div>
);
