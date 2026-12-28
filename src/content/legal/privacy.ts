import type { LegalDocument } from "./types";

export const PRIVACY: Record<"pt-BR" | "en" | "es", LegalDocument> = {
  "pt-BR": {
    eyebrow: "LEGAL · PRIVACIDADE",
    title: "Política de Privacidade",
    updatedLabel: "Última atualização: 25 de dezembro de 2026",
    intro:
      "Esta Política de Privacidade descreve quais dados o energyOS coleta, por que os utiliza, com quem os compartilha, como os armazena, por quanto tempo os mantém e como você pode exercer seus direitos, em conformidade com a Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018 — LGPD).",
    draftNotice:
      "Se você tiver dúvidas sobre qualquer item desta política, fale conosco pelo e-mail de contato indicado ao final da página.",
    sections: [
      {
        id: "controller",
        title: "1. Controlador e contato",
        blocks: [
          {
            kind: "p",
            text: "O energyOS é um aplicativo independente, operado por seu desenvolvedor, sem pessoa jurídica constituída. Para fins da LGPD, o operador do serviço é o controlador dos dados pessoais tratados nele.",
          },
          {
            kind: "p",
            text: "Canal do encarregado (DPO) e para exercer direitos: gutiajs@gmail.com.",
          },
        ],
      },
      {
        id: "data",
        title: "2. Dados que coletamos",
        blocks: [
          {
            kind: "p",
            text: "Coletamos apenas os dados necessários para operar o energyOS. As categorias abaixo refletem o que o código do aplicativo coleta e armazena atualmente.",
          },
          { kind: "sub", text: "Conta e perfil" },
          {
            kind: "ul",
            items: [
              "Dados de autenticação: e-mail, senha (gerenciada pelo Firebase Authentication; o energyOS não tem acesso à senha em texto claro), UID do Firebase, provedor de login (e-mail/senha ou Google) e, no login com Google, nome, e-mail e foto fornecidos pelo Google.",
              "Dados de perfil: nome de exibição, nome de usuário (@), foto de perfil, imagem de banner, bio, conquistas destacadas, decorações e escudos equipados, sequência atual e recorde, XP, nível, liga, papel na conta (usuário/admin) e datas de criação e última atividade.",
              "Preferências e configurações: idioma, fuso horário, tema, preferências de notificação e som, horários de sono e foco, lembretes, moedas, estado do onboarding e períodos de modo férias.",
              "Visibilidade para outros usuários: usuários autenticados podem ver seu nome de exibição, @, foto, bio, conquistas, sequência, XP, liga, selo Premium e os grupos em que vocês compartilham participação. Seu e-mail não é exibido a outros usuários.",
            ],
          },
          { kind: "sub", text: "Rotina, bem-estar e produtividade" },
          {
            kind: "ul",
            items: [
              "Check-ins diários: data, horas de sono, minutos de estudo e treino e nível de energia (1 a 5); registro diário da missão de sono (data do check-in).",
              "Hábitos e metas: nomes, ícones, horários e frequências, conclusões diárias e registros de progresso.",
              "Tarefas e planejamento: tarefas diárias e histórico, categorias, etiquetas, itens do planejamento semanal e ocorrências (título, notas, data, horário, duração e conclusão), cartões do kanban (título, descrição, status, prioridade, prazo, etiquetas, responsável e imagens anexadas).",
              "Foco: sessões de foco (início, fim, duração, pausas, energia/aura selecionada e eventos), participação em salas de foco (sala, código, participantes, pedidos de entrada e presença) e progresso do jardim.",
              "Relatórios e insights: relatórios semanais, resumos mensais, histórico de recaps e insights gerados automaticamente a partir dos seus registros.",
              "Gamificação e loja: XP, moedas, conquistas, itens comprados (auras, decorações, escudos, poções), pedidos de compra e uso de itens.",
            ],
          },
          { kind: "sub", text: "Recursos sociais" },
          {
            kind: "ul",
            items: [
              "Amizades e busca: relação de amigos e solicitações, busca por nome ou @. A busca retorna nome, @, foto, decoração equipada, sequência e status Premium.",
              "Mensagens diretas: conteúdo de texto, anexos (imagens, vídeos e documentos com nome, tipo, tamanho e duração), respostas, edições, reações, mensagens fixadas e confirmações de leitura.",
              "Grupos e ligas: nome, descrição, emoji/avatar, visibilidade (público ou privado), membros, papéis, convites, mensagens do grupo, reações, fixadas, leituras, missões semanais, marcos, contribuições, participação em ligas e rankings.",
            ],
          },
          { kind: "sub", text: "Premium e pagamentos" },
          {
            kind: "ul",
            items: [
              "Assinatura: plano (mensal ou anual), status, início, próxima cobrança, acesso até, IDs de assinatura/pedido do provedor, e-mail do comprador, status de pagamento e ID de cliente do provedor.",
              "Histórico de pagamentos: eventos de webhook recebidos da Kiwify, incluindo o payload completo enviado por ela (que pode conter nome, e-mail, telefone, documento e dados do pedido, conforme o que a Kiwify envia).",
              "Vínculo de compra por e-mail: e-mail do comprador, data de verificação, código de verificação armazenado apenas como hash, tentativas e registros de solicitação (limite de taxa).",
              "O energyOS não recebe nem armazena dados completos de cartão de crédito ou débito; o pagamento é processado pela Kiwify.",
            ],
          },
          { kind: "sub", text: "Google Calendar (opcional, apenas Premium)" },
          {
            kind: "p",
            text: "Os detalhes completos estão na seção “Google Calendar e Uso Limitado”.",
          },
          { kind: "sub", text: "Dados técnicos, cookies e armazenamento local" },
          {
            kind: "ul",
            items: [
              "Registros de servidor: a aplicação é hospedada na Vercel, que pode processar endereço IP, user-agent e metadados de requisição em logs de execução e segurança.",
              "Notificações push: endpoint do serviço de push do navegador/dispositivo, chaves de criptografia (p256dh e auth), user-agent, nome do dispositivo, datas de uso, contadores de falha e eventos de engajamento (abertura, clique, dispensa) de lembretes Premium.",
              "Armazenamento no navegador: cookie de sessão energyos_session (indicador de sessão, 7 dias), tokens de autenticação do Firebase e preferências locais (tema, idioma, som, permissão de notificação, tour/onboarding e estado do app).",
              "Não utilizamos ferramentas de analytics, pixels ou rastreadores de terceiros: o aplicativo não carrega Google Analytics nem scripts de publicidade.",
            ],
          },
          { kind: "sub", text: "Dados recebidos de terceiros" },
          {
            kind: "ul",
            items: [
              "Google: ao entrar com Google, recebemos nome, e-mail, foto e UID da conta Google.",
              "Kiwify: ao contratar o Premium, recebemos dados da compra e da assinatura por webhook.",
              "Google Calendar: ao conectar sua conta, lemos, criamos, editamos e excluímos eventos e dados do calendário conforme os escopos autorizados e as ações que você realiza.",
            ],
          },
        ],
      },
      {
        id: "purposes",
        title: "3. Para que usamos os dados",
        blocks: [
          { kind: "p", text: "Usamos os dados para:" },
          {
            kind: "ul",
            items: [
              "Criar e manter sua conta, autenticar seu acesso e sincronizar preferências (execução de contrato).",
              "Fornecer as funcionalidades do app: check-ins, hábitos, metas, tarefas, planejamento, kanban, foco, jardim, relatórios, insights, conquistas, loja e ligas (execução de contrato).",
              "Operar recursos sociais: amigos, mensagens, grupos, rankings e salas de foco (execução de contrato).",
              "Processar o Premium, liberar e encerrar acesso conforme o status da assinatura e manter registros de compra (execução de contrato e obrigações legais).",
              "Enviar e-mails transacionais: redefinição de senha (Firebase) e código de verificação para vincular compra feita com outro e-mail (Resend).",
              "Enviar notificações no app e notificações push que você ativou, incluindo lembretes Premium (execução de contrato/consentimento, conforme o caso).",
              "Sincronizar com o Google Calendar somente quando você conecta sua conta (consentimento, revogável a qualquer momento).",
              "Garantir segurança, prevenir fraude e abuso, moderar grupos e aplicar os Termos de Uso (legítimo interesse e obrigações legais).",
              "Responder solicitações de suporte e de exercício de direitos (consentimento/legítimo interesse).",
            ],
          },
          {
            kind: "p",
            text: "Não utilizamos seus dados para publicidade comportamental nem vendemos dados pessoais. O único conteúdo promocional exibido é um vídeo institucional do próprio energyOS apresentado a usuários do plano gratuito após sessões de foco; não há anúncios de redes de terceiros.",
          },
        ],
      },
      {
        id: "sharing",
        title: "4. Com quem compartilhamos",
        blocks: [
          {
            kind: "p",
            text: "Compartilhamos dados somente com os provedores necessários para operar o serviço e com outros usuários quando você usa recursos sociais:",
          },
          {
            kind: "ul",
            items: [
              "Google / Firebase Authentication: autenticação e login com Google. Recebe e-mail, senha (gerenciada por ele), nome, foto e tokens; processa dados nos EUA e em outros países.",
              "Google Calendar API: apenas para usuários Premium que conectam a conta; leitura, criação, edição e exclusão de eventos do calendário principal quando você gerencia eventos pelo energyOS, e criação/gestão do calendário dedicado “energyOS”.",
              "Neon: banco de dados PostgreSQL hospedado na AWS em us-east-2 (Ohio, Estados Unidos), onde ficam armazenados os dados do aplicativo.",
              "Vercel: hospedagem da aplicação e execução das rotas de API; pode processar logs de acesso e erro.",
              "Cloudinary: armazenamento de imagens e arquivos enviados (fotos de perfil e banners, ícones, anexos de mensagens e imagens de tarefas).",
              "Kiwify: checkout, cobrança recorrente, cancelamento e reembolso do Premium; recebe os dados informados no checkout e envia eventos de pagamento ao energyOS.",
              "Resend: envio de e-mail com código de verificação no fluxo de vínculo de compra.",
              "Serviços de push do navegador/sistema operacional: entrega de notificações push que você ativou; recebem o endpoint e o conteúdo criptografado da notificação.",
              "Sentry: monitoramento de erros e desempenho; recebe eventos de erro, stack traces, dados técnicos do dispositivo e identificador interno do usuário (nunca e-mail, nome ou conteúdo de mensagens).",
              "PostHog: analítica de produto; recebe eventos de uso (ex.: foco iniciado/concluído, recompensas, visualizações de páginas), identificador interno do usuário e dados técnicos do dispositivo. Textos de formulações e campos de entrada são mascarados, e nenhum e-mail, nome, bio ou dado de sono é enviado.",
              "Outros usuários: conforme o uso do app, dados de perfil, mensagens, participação em grupos, ligas e rankings podem ser visíveis a amigos, membros de grupos ou outros usuários autenticados. Grupos públicos podem ser encontrados e acessados conforme as regras do app.",
              "Autoridades públicas: quando exigido por lei ou ordem judicial.",
            ],
          },
          {
            kind: "p",
            text: "Não vendemos dados pessoais. A lista acima cobre todos os subprocessadores utilizados pelo serviço atualmente; cada provedor é contratado com obrigações de proteção de dados compatíveis com a LGPD.",
          },
        ],
      },
      {
        id: "google-calendar",
        title: "5. Google Calendar e Uso Limitado",
        blocks: [
          {
            kind: "p",
            text: "A sincronização com o Google Calendar é opcional, exclusiva para assinantes Premium e só ocorre depois que você autoriza o acesso na tela de consentimento do Google.",
          },
          { kind: "p", text: "Escopos solicitados:" },
          {
            kind: "ul",
            items: [
              "openid e email: identificar a conta Google conectada (e-mail).",
              "calendar.events: ler, criar, editar e excluir eventos do seu calendário principal.",
              "calendar.app.created: criar e gerenciar um calendário secundário dedicado chamado “energyOS” e os eventos criados nele pelo energyOS.",
            ],
          },
          { kind: "sub", text: "O que é lido" },
          {
            kind: "ul",
            items: [
              "Eventos do seu calendário principal do Google, inicialmente no intervalo de 366 dias antes a 366 dias depois da conexão, e depois de forma incremental usando o token de sincronização.",
              "Para cada evento, armazenamos uma cópia local com título, descrição, início, fim, indicação de dia inteiro, recorrência, link do evento, status e o JSON bruto retornado pela API do Google, que pode incluir local, organizador, participantes, lembretes e outros campos enviados pelo Google.",
              "Esses eventos são exibidos somente para você nas telas de planejamento do energyOS e podem ser editados ou excluídos por lá quando você tem o escopo calendar.events.",
            ],
          },
          { kind: "sub", text: "O que é criado" },
          {
            kind: "ul",
            items: [
              "Um calendário secundário dedicado chamado “energyOS” na sua conta Google.",
              "Eventos nesse calendário para itens do planejamento semanal que tenham data, com título, nota/descrição, data e horário, marcação de conclusão e lembretes desativados. No estado atual do código, apenas itens do planejamento semanal são enviados ao Google Calendar.",
              "Atualizações e exclusões desses eventos no calendário “energyOS” acompanham alterações feitas no energyOS. Eventos criados pelo Planejamento também podem ser inseridos, editados ou excluídos diretamente no seu calendário principal do Google, conforme as ações que você tomar.",
            ],
          },
          { kind: "sub", text: "O que é armazenado no energyOS" },
          {
            kind: "ul",
            items: [
              "Tokens de acesso e de atualização (refresh token) do Google, criptografados em repouso com AES-256-GCM.",
              "E-mail da conta Google, ID do calendário “energyOS”, token de sincronização incremental, status e erros da última sincronização e preferência de pausa.",
              "Mapeamento entre itens do energyOS e IDs de eventos do Google, cópia local dos eventos do calendário principal descrita acima e os escopos concedidos pela sua conta Google (para verificar se a edição está autorizada).",
            ],
          },
          { kind: "sub", text: "Como desconectar" },
          {
            kind: "p",
            text: "Você pode pausar a sincronização ou desconectar a qualquer momento em Configurações > Integrações > Google Calendar. Ao desconectar, o energyOS revoga o token no Google e apaga os tokens, o mapeamento e os eventos importados armazenados no banco. Eventos já criados no calendário “energyOS” permanecem na sua conta Google e podem ser apagados por você no próprio Google Calendar. Você também pode revogar o acesso diretamente nas configurações de segurança da sua Conta Google (myaccount.google.com/permissions).",
          },
          { kind: "sub", text: "Política de Dados do Usuário do Google e Uso Limitado" },
          {
            kind: "p",
            text: "O uso e a transferência para qualquer outro aplicativo, pelo energyOS, de informações recebidas das APIs do Google obedecerão à Política de Dados do Usuário dos Serviços de API do Google, incluindo os requisitos de Uso Limitado.",
          },
          {
            kind: "p",
            text: "Não usamos dados recebidos das APIs do Google para publicidade, não os vendemos e não os transferimos a terceiros, exceto quando necessário para fornecer ou melhorar a funcionalidade de sincronização solicitada por você, para cumprir exigências legais ou de segurança, ou em caso de fusão/aquisição com aviso e continuidade desta política. O acesso humano a esses dados é restrito e só ocorre com seu consentimento, por necessidade de segurança/investigação, por exigência legal ou para uso interno com dados agregados/anônimos.",
          },
          {
            kind: "p",
            text: "Esta seção descreve o uso que fazemos dos dados recebidos das APIs do Google e está alinhada à configuração do aplicativo no Google Cloud Console.",
          },
        ],
      },
      {
        id: "storage",
        title: "6. Armazenamento, segurança e transferência internacional",
        blocks: [
          {
            kind: "p",
            text: "Os dados são armazenados em banco PostgreSQL na Neon, hospedado na AWS us-east-2 (Estados Unidos). Arquivos de mídia ficam na Cloudinary. A aplicação é hospedada na Vercel. O acesso ao banco é restrito à aplicação e a administradores autorizados, e ações administrativas sensíveis são registradas em log de auditoria.",
          },
          {
            kind: "p",
            text: "Medidas de segurança: conexões HTTPS/TLS, tokens OAuth do Google criptografados com AES-256-GCM, senhas gerenciadas pelo Firebase Authentication, controle de acesso por conta e cabeçalhos de segurança HTTP. Nenhum sistema é totalmente seguro; em caso de incidente relevante, adotaremos as medidas e comunicações exigidas pela LGPD.",
          },
          {
            kind: "p",
            text: "Transferência internacional: alguns provedores (Google/Firebase, Neon/AWS, Vercel, Cloudinary, Resend, Kiwify) processam dados fora do Brasil, inclusive nos Estados Unidos. Essas transferências se apoiam nos mecanismos contratuais e certificações adotados por cada provedor (como cláusulas contratuais padrão e o Data Privacy Framework, quando aplicável), nos termos do art. 33 da LGPD.",
          },
        ],
      },
      {
        id: "retention",
        title: "7. Retenção",
        blocks: [
          {
            kind: "p",
            text: "Mantemos seus dados enquanto sua conta estiver ativa e pelo tempo necessário para fornecer o serviço. Dados de assinatura, pagamento e registros de auditoria podem ser mantidos após o encerramento da conta para cumprir obrigações legais, fiscais e regulatórias e para defesa em processos. Tokens e dados do Google Calendar são apagados quando você desconecta a integração.",
          },
          {
            kind: "p",
            text: "Backups e logs de servidor seguem os prazos técnicos dos respectivos provedores e são eliminados ou anonimizados conforme seus ciclos de retenção. Registros de auditoria administrativa são mantidos pelo período necessário à segurança e à defesa de direitos.",
          },
        ],
      },
      {
        id: "deletion",
        title: "8. Exclusão da conta e dos dados",
        blocks: [
          {
            kind: "p",
            text: "Você pode excluir sua conta em Configurações > Conta > Excluir conta. No estado atual do código, esse botão exclui apenas o usuário no Firebase Authentication (credenciais de login). Os dados do aplicativo armazenados no banco do energyOS (perfil, check-ins, tarefas, mensagens, assinatura, calendário etc.) não são apagados automaticamente por essa ação.",
          },
          {
            kind: "p",
            text: "Para solicitar a exclusão definitiva de todos os seus dados, envie um pedido para gutiajs@gmail.com usando o mesmo e-mail da conta. Antes de excluir, desconecte o Google Calendar em Configurações > Integrações, se estiver conectado. Atendemos solicitações de exclusão em até 15 dias úteis.",
          },
          {
            kind: "p",
            text: "Algumas informações podem ser mantidas quando houver obrigação legal ou para exercício regular de direitos (por exemplo, registros de pagamento e logs de auditoria).",
          },
        ],
      },
      {
        id: "rights",
        title: "9. Seus direitos (LGPD)",
        blocks: [
          { kind: "p", text: "Nos termos da LGPD (art. 18), você pode solicitar:" },
          {
            kind: "ul",
            items: [
              "Confirmação da existência de tratamento.",
              "Acesso aos seus dados.",
              "Correção de dados incompletos, inexatos ou desatualizados.",
              "Anonimização, bloqueio ou eliminação de dados desnecessários, excessivos ou tratados em desconformidade com a LGPD.",
              "Portabilidade dos dados a outro fornecedor, mediante requisição expressa, observados segredos comercial e industrial.",
              "Eliminação dos dados tratados com base no consentimento.",
              "Informação sobre entidades com as quais compartilhamos dados.",
              "Informação sobre a possibilidade de não fornecer consentimento e suas consequências.",
              "Revogação do consentimento a qualquer momento (por exemplo, desconectando o Google Calendar ou desativando notificações push).",
              "Revisão de decisões tomadas unicamente com base em tratamento automatizado que afetem seus interesses; os insights e relatórios do app são informativos e gerados a partir dos seus registros.",
            ],
          },
          {
            kind: "p",
            text: "Para exercer seus direitos, entre em contato pelo e-mail gutiajs@gmail.com. Podemos pedir informações para confirmar sua identidade antes de atender. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).",
          },
        ],
      },
      {
        id: "children",
        title: "10. Menores de idade",
        blocks: [
          {
            kind: "p",
            text: "O energyOS não é destinado a menores de 18 anos. Não coletamos intencionalmente dados de crianças ou adolescentes. Se identificarmos uma conta de menor, poderemos encerrá-la e excluir os dados.",
          },
        ],
      },
      {
        id: "cookies",
        title: "11. Cookies e armazenamento local",
        blocks: [
          { kind: "p", text: "Usamos apenas armazenamento essencial e de preferências:" },
          {
            kind: "ul",
            items: [
              "Cookie energyos_session: marca que há uma sessão ativa no navegador por até 7 dias; não contém dados pessoais além do indicador.",
              "Firebase Authentication: armazena tokens de sessão no navegador para manter o login.",
              "localStorage: idioma, tema, preferências de som e notificação, estado de tour/onboarding e dados locais do app.",
              "Não usamos cookies de publicidade, analytics ou rastreadores de terceiros: o aplicativo não carrega Google Analytics nem pixels de marketing.",
            ],
          },
          {
            kind: "p",
            text: "Você pode limpar cookies e dados do navegador a qualquer momento, mas isso encerra sua sessão e pode redefinir preferências locais.",
          },
        ],
      },
      {
        id: "changes",
        title: "12. Alterações desta política",
        blocks: [
          {
            kind: "p",
            text: "Podemos atualizar esta política para refletir mudanças no app, nos provedores ou na legislação. A versão vigente fica sempre nesta página, com a data de atualização indicada no topo. Alterações relevantes poderão ser comunicadas no app ou por e-mail, quando aplicável.",
          },
        ],
      },
      {
        id: "contact",
        title: "13. Contato",
        blocks: [
          {
            kind: "p",
            text: "Dúvidas, solicitações ou reclamações sobre privacidade e proteção de dados: gutiajs@gmail.com (também é o canal do encarregado).",
          },
          {
            kind: "p",
            text: "Para questões sobre a assinatura Premium, você também pode usar os canais de atendimento da Kiwify.",
          },
        ],
      },
    ],
  },

  en: {
    eyebrow: "LEGAL · PRIVACY",
    title: "Privacy Policy",
    updatedLabel: "Last updated: December 25, 2026",
    intro:
      "This Privacy Policy explains what data energyOS collects, why it uses that data, who it shares it with, how it stores it, how long it keeps it, and how you can exercise your rights, in accordance with Brazil's General Data Protection Law (Lei nº 13.709/2018 — LGPD).",
    draftNotice:
      "If you have questions about any item in this policy, contact us at the email address listed at the end of the page.",
    sections: [
      {
        id: "controller",
        title: "1. Controller and contact",
        blocks: [
          {
            kind: "p",
            text: "energyOS is an independent application, operated by its developer, with no incorporated legal entity. For LGPD purposes, the service operator is the controller of the personal data processed in it.",
          },
          {
            kind: "p",
            text: "Data Protection Officer (DPO) and rights request channel: gutiajs@gmail.com.",
          },
        ],
      },
      {
        id: "data",
        title: "2. Data we collect",
        blocks: [
          {
            kind: "p",
            text: "We collect only the data needed to operate energyOS. The categories below reflect what the application code currently collects and stores.",
          },
          { kind: "sub", text: "Account and profile" },
          {
            kind: "ul",
            items: [
              "Authentication data: email, password (managed by Firebase Authentication; energyOS has no access to the plain-text password), Firebase UID, sign-in provider (email/password or Google), and, when you sign in with Google, the name, email and photo provided by Google.",
              "Profile data: display name, username (@), profile photo, banner image, bio, featured achievements, equipped decorations and shields, current and longest streak, XP, level, league, account role (user/admin), and creation and last-activity dates.",
              "Preferences and settings: language, timezone, theme, notification and sound preferences, sleep and focus times, reminders, coins, onboarding state and vacation mode periods.",
              "Visibility to other users: authenticated users can see your display name, @, photo, bio, achievements, streak, XP, league, Premium badge and the groups you share. Your email is not shown to other users.",
            ],
          },
          { kind: "sub", text: "Routine, wellness and productivity" },
          {
            kind: "ul",
            items: [
              "Daily check-ins: date, hours of sleep, study and training minutes, and energy level (1 to 5); daily sleep mission record (check-in date).",
              "Habits and goals: names, icons, schedules and frequencies, daily completions and progress logs.",
              "Tasks and planning: daily tasks and history, categories, labels, weekly planner items and occurrences (title, notes, date, time, duration and completion), kanban cards (title, description, status, priority, due date, labels, assignee and attached images).",
              "Focus: focus sessions (start, end, duration, pauses, selected energy/aura and events), focus room participation (room, code, participants, join requests and presence) and garden progress.",
              "Reports and insights: weekly reports, monthly recaps, recap history and insights generated automatically from your records.",
              "Gamification and store: XP, coins, achievements, purchased items (auras, decorations, shields, potions), purchase requests and item usage.",
            ],
          },
          { kind: "sub", text: "Social features" },
          {
            kind: "ul",
            items: [
              "Friends and search: friends list and requests, search by name or @. Search returns name, @, photo, equipped decoration, streak and Premium status.",
              "Direct messages: text content, attachments (images, videos and documents with name, type, size and duration), replies, edits, reactions, pinned messages and read receipts.",
              "Groups and leagues: name, description, emoji/avatar, visibility (public or private), members, roles, invites, group messages, reactions, pins, reads, weekly quests, milestones, contributions, league participation and rankings.",
            ],
          },
          { kind: "sub", text: "Premium and payments" },
          {
            kind: "ul",
            items: [
              "Subscription: plan (monthly or annual), status, start date, next billing date, access until, provider subscription/order IDs, buyer email, payment status and provider customer ID.",
              "Payment history: webhook events received from Kiwify, including the full payload sent by Kiwify (which may contain name, email, phone, tax ID and order data, depending on what Kiwify sends).",
              "Purchase-email linking: buyer email, verification date, verification code stored only as a hash, attempts and request records (rate limiting).",
              "energyOS does not receive or store full credit or debit card data; payment is processed by Kiwify.",
            ],
          },
          { kind: "sub", text: "Google Calendar (optional, Premium only)" },
          {
            kind: "p",
            text: "Full details are in the “Google Calendar and Limited Use” section.",
          },
          { kind: "sub", text: "Technical data, cookies and local storage" },
          {
            kind: "ul",
            items: [
              "Server logs: the application is hosted on Vercel, which may process IP address, user-agent and request metadata in execution and security logs.",
              "Push notifications: browser/device push service endpoint, encryption keys (p256dh and auth), user-agent, device name, usage dates, failure counters and engagement events (opened, clicked, dismissed) for Premium reminders.",
              "Browser storage: energyos_session session cookie (session indicator, 7 days), Firebase authentication tokens and local preferences (theme, language, sound, notification permission, tour/onboarding and app state).",
              "We do not use analytics tools, pixels or third-party trackers: the application does not load Google Analytics or advertising scripts.",
            ],
          },
          { kind: "sub", text: "Data received from third parties" },
          {
            kind: "ul",
            items: [
              "Google: when you sign in with Google, we receive your Google account name, email, photo and UID.",
              "Kiwify: when you purchase Premium, we receive purchase and subscription data via webhook.",
              "Google Calendar: when you connect your account, we read, create, edit and delete calendar events and data according to the authorized scopes and the actions you take.",
            ],
          },
        ],
      },
      {
        id: "purposes",
        title: "3. Why we use data",
        blocks: [
          { kind: "p", text: "We use data to:" },
          {
            kind: "ul",
            items: [
              "Create and maintain your account, authenticate access and sync preferences (performance of contract).",
              "Provide app features: check-ins, habits, goals, tasks, planning, kanban, focus, garden, reports, insights, achievements, store and leagues (performance of contract).",
              "Operate social features: friends, messages, groups, rankings and focus rooms (performance of contract).",
              "Process Premium, grant and end access according to subscription status, and keep purchase records (performance of contract and legal obligations).",
              "Send transactional emails: password reset (Firebase) and a verification code to link a purchase made with another email (Resend).",
              "Send in-app notifications and push notifications you enabled, including Premium reminders (performance of contract/consent, as applicable).",
              "Sync with Google Calendar only when you connect your account (consent, revocable at any time).",
              "Ensure security, prevent fraud and abuse, moderate groups and enforce the Terms of Use (legitimate interest and legal obligations).",
              "Respond to support and data rights requests (consent/legitimate interest).",
            ],
          },
          {
            kind: "p",
            text: "We do not use your data for behavioral advertising and we do not sell personal data. The only promotional content shown is a first-party energyOS video presented to free-plan users after focus sessions; there are no third-party ad network ads.",
          },
        ],
      },
      {
        id: "sharing",
        title: "4. Who we share data with",
        blocks: [
          {
            kind: "p",
            text: "We share data only with the providers needed to operate the service and with other users when you use social features:",
          },
          {
            kind: "ul",
            items: [
              "Google / Firebase Authentication: authentication and Google sign-in. Receives email, password (managed by it), name, photo and tokens; processes data in the US and other countries.",
              "Google Calendar API: only for Premium users who connect their account; reads, creates, edits and deletes events in the primary calendar when you manage events through energyOS, and creates/manages the dedicated “energyOS” calendar.",
              "Neon: PostgreSQL database hosted on AWS in us-east-2 (Ohio, United States), where application data is stored.",
              "Vercel: application hosting and API route execution; may process access and error logs.",
              "Cloudinary: storage of uploaded images and files (profile photos and banners, icons, message attachments and task images).",
              "Kiwify: Premium checkout, recurring billing, cancellation and refunds; receives the data entered at checkout and sends payment events to energyOS.",
              "Resend: sends the verification email in the purchase-linking flow.",
              "Browser/operating system push services: delivery of push notifications you enabled; receive the endpoint and the encrypted notification content.",
              "Sentry: error and performance monitoring; receives error events, stack traces, device technical data and the user's internal identifier (never email, name or message content).",
              "PostHog: product analytics; receives usage events (e.g. focus started/completed, rewards, page views), the user's internal identifier and device technical data. Form text and input fields are masked, and no email, name, bio or sleep data is sent.",
              "Other users: depending on how you use the app, profile data, messages, group participation, leagues and rankings may be visible to friends, group members or other authenticated users. Public groups may be found and accessed according to the app rules.",
              "Public authorities: when required by law or court order.",
            ],
          },
          {
            kind: "p",
            text: "We do not sell personal data. The list above covers all subprocessors currently used by the service; each provider is contracted with data-protection obligations compatible with the LGPD.",
          },
        ],
      },
      {
        id: "google-calendar",
        title: "5. Google Calendar and Limited Use",
        blocks: [
          {
            kind: "p",
            text: "Google Calendar sync is optional, available only to Premium subscribers, and happens only after you authorize access on Google's consent screen.",
          },
          { kind: "p", text: "Requested scopes:" },
          {
            kind: "ul",
            items: [
              "openid and email: identify the connected Google account (email).",
              "calendar.events: read, create, edit and delete events in your primary calendar.",
              "calendar.app.created: create and manage a dedicated secondary calendar called “energyOS” and the events created in it by energyOS.",
            ],
          },
          { kind: "sub", text: "What is read" },
          {
            kind: "ul",
            items: [
              "Events from your primary Google calendar, initially within 366 days before to 366 days after connection, and then incrementally using the sync token.",
              "For each event, we store a local copy with title, description, start, end, all-day flag, recurrence, event link, status and the raw JSON returned by the Google API, which may include location, organizer, attendees, reminders and other fields sent by Google.",
              "These events are shown only to you on energyOS planning screens, where you can edit or delete them when you have granted the calendar.events scope.",
            ],
          },
          { kind: "sub", text: "What is created" },
          {
            kind: "ul",
            items: [
              "A dedicated secondary calendar called “energyOS” in your Google account.",
              "Events in that calendar for dated weekly planner items, with title, note/description, date and time, completion marker and reminders disabled. In the current code, only weekly planner items are sent to Google Calendar.",
              "Updates and deletions of those events in the “energyOS” calendar follow changes made in energyOS. Events created from the Planner may also be inserted, edited or deleted directly in your primary Google calendar according to the actions you take.",
            ],
          },
          { kind: "sub", text: "What is stored in energyOS" },
          {
            kind: "ul",
            items: [
              "Google access and refresh tokens, encrypted at rest with AES-256-GCM.",
              "Google account email, “energyOS” calendar ID, incremental sync token, last sync status and errors, and pause preference.",
              "Mapping between energyOS items and Google event IDs, the local copy of primary calendar events described above and the scopes granted by your Google account (to check whether editing is authorized).",
            ],
          },
          { kind: "sub", text: "How to disconnect" },
          {
            kind: "p",
            text: "You can pause sync or disconnect at any time in Settings > Integrations > Google Calendar. On disconnect, energyOS revokes the token at Google and deletes the tokens, mapping and imported events stored in the database. Events already created in the “energyOS” calendar remain in your Google account and can be deleted by you in Google Calendar. You can also revoke access directly in your Google Account security settings (myaccount.google.com/permissions).",
          },
          { kind: "sub", text: "Google API Services User Data Policy and Limited Use" },
          {
            kind: "p",
            text: "energyOS's use and transfer to any other app of information received from Google APIs will adhere to the Google API Services User Data Policy, including the Limited Use requirements.",
          },
          {
            kind: "p",
            text: "We do not use data received from Google APIs for advertising, do not sell it, and do not transfer it to third parties except when necessary to provide or improve the sync functionality you requested, to comply with legal or security requirements, or in the event of a merger/acquisition with notice and continuation of this policy. Human access to this data is restricted and occurs only with your consent, for security/investigation needs, for legal requirements, or for internal use with aggregated/anonymized data.",
          },
          {
            kind: "p",
            text: "This section describes how we use data received from Google APIs and is aligned with the application configuration in Google Cloud Console.",
          },
        ],
      },
      {
        id: "storage",
        title: "6. Storage, security and international transfers",
        blocks: [
          {
            kind: "p",
            text: "Data is stored in a PostgreSQL database on Neon, hosted on AWS us-east-2 (United States). Media files are stored on Cloudinary. The application is hosted on Vercel. Database access is restricted to the application and authorized administrators, and sensitive administrative actions are recorded in an audit log.",
          },
          {
            kind: "p",
            text: "Security measures: HTTPS/TLS connections, Google OAuth tokens encrypted with AES-256-GCM, passwords managed by Firebase Authentication, per-account access control and HTTP security headers. No system is completely secure; in the event of a relevant incident, we will take the measures and communications required by the LGPD.",
          },
          {
            kind: "p",
            text: "International transfers: some providers (Google/Firebase, Neon/AWS, Vercel, Cloudinary, Resend, Kiwify) process data outside Brazil, including in the United States. These transfers rely on the contractual mechanisms and certifications adopted by each provider (such as standard contractual clauses and the Data Privacy Framework, where applicable), under LGPD art. 33.",
          },
        ],
      },
      {
        id: "retention",
        title: "7. Retention",
        blocks: [
          {
            kind: "p",
            text: "We keep your data while your account is active and for as long as needed to provide the service. Subscription, payment and audit records may be kept after account closure to comply with legal, tax and regulatory obligations and to defend legal claims. Google Calendar tokens and data are deleted when you disconnect the integration.",
          },
          {
            kind: "p",
            text: "Backups and server logs follow the technical retention periods of the respective providers and are deleted or anonymized according to their retention cycles. Administrative audit records are kept for the period necessary for security and the exercise of rights.",
          },
        ],
      },
      {
        id: "deletion",
        title: "8. Account and data deletion",
        blocks: [
          {
            kind: "p",
            text: "You can delete your account in Settings > Account > Delete account. In the current code, this button deletes only the Firebase Authentication user (sign-in credentials). Application data stored in the energyOS database (profile, check-ins, tasks, messages, subscription, calendar, etc.) is not automatically deleted by this action.",
          },
          {
            kind: "p",
            text: "To request permanent deletion of all your data, send a request to gutiajs@gmail.com using the same email as your account. Before deleting, disconnect Google Calendar in Settings > Integrations if connected. We respond to deletion requests within 15 business days.",
          },
          {
            kind: "p",
            text: "Some information may be retained where required by law or for the regular exercise of rights (for example, payment records and audit logs).",
          },
        ],
      },
      {
        id: "rights",
        title: "9. Your rights (LGPD)",
        blocks: [
          { kind: "p", text: "Under the LGPD (art. 18), you may request:" },
          {
            kind: "ul",
            items: [
              "Confirmation that processing exists.",
              "Access to your data.",
              "Correction of incomplete, inaccurate or outdated data.",
              "Anonymization, blocking or deletion of unnecessary, excessive or unlawfully processed data.",
              "Portability to another provider, upon express request, subject to trade and industrial secrets.",
              "Deletion of data processed based on consent.",
              "Information about the entities with which we share data.",
              "Information about the possibility of not providing consent and its consequences.",
              "Withdrawal of consent at any time (for example, by disconnecting Google Calendar or disabling push notifications).",
              "Review of decisions made solely on automated processing that affect your interests; the app's insights and reports are informational and generated from your records.",
            ],
          },
          {
            kind: "p",
            text: "To exercise your rights, contact us at gutiajs@gmail.com. We may ask for information to confirm your identity before responding. You may also complain to the Brazilian Data Protection Authority (ANPD).",
          },
        ],
      },
      {
        id: "children",
        title: "10. Minors",
        blocks: [
          {
            kind: "p",
            text: "energyOS is not intended for people under 18 years old. We do not knowingly collect data from children or adolescents. If we identify an account of a minor, we may close it and delete the data.",
          },
        ],
      },
      {
        id: "cookies",
        title: "11. Cookies and local storage",
        blocks: [
          { kind: "p", text: "We use only essential and preference storage:" },
          {
            kind: "ul",
            items: [
              "energyos_session cookie: marks that there is an active session in the browser for up to 7 days; it contains no personal data beyond that indicator.",
              "Firebase Authentication: stores session tokens in the browser to keep you signed in.",
              "localStorage: language, theme, sound and notification preferences, tour/onboarding state and local app data.",
              "We do not use advertising cookies, analytics or third-party trackers: the application does not load Google Analytics or marketing pixels.",
            ],
          },
          {
            kind: "p",
            text: "You can clear cookies and browser data at any time, but this signs you out and may reset local preferences.",
          },
        ],
      },
      {
        id: "changes",
        title: "12. Changes to this policy",
        blocks: [
          {
            kind: "p",
            text: "We may update this policy to reflect changes in the app, providers or legislation. The current version is always available on this page, with the update date shown at the top. Material changes may be communicated in the app or by email, when applicable.",
          },
        ],
      },
      {
        id: "contact",
        title: "13. Contact",
        blocks: [
          {
            kind: "p",
            text: "Questions, requests or complaints about privacy and data protection: gutiajs@gmail.com (also the DPO channel).",
          },
          {
            kind: "p",
            text: "For Premium subscription matters, you may also use Kiwify's support channels.",
          },
        ],
      },
    ],
  },

  es: {
    eyebrow: "LEGAL · PRIVACIDAD",
    title: "Política de Privacidad",
    updatedLabel: "Última actualización: 25 de diciembre de 2026",
    intro:
      "Esta Política de Privacidad explica qué datos recopila energyOS, por qué los utiliza, con quién los comparte, cómo los almacena, durante cuánto tiempo los conserva y cómo puedes ejercer tus derechos, de conformidad con la Ley General de Protección de Datos Personales de Brasil (Lei nº 13.709/2018 — LGPD).",
    draftNotice:
      "Si tienes dudas sobre cualquier punto de esta política, contáctanos en el correo indicado al final de la página.",
    sections: [
      {
        id: "controller",
        title: "1. Responsable y contacto",
        blocks: [
          {
            kind: "p",
            text: "energyOS es una aplicación independiente, operada por su desarrollador, sin persona jurídica constituida. A efectos de la LGPD, el operador del servicio es el responsable de los datos personales tratados en él.",
          },
          {
            kind: "p",
            text: "Canal del Delegado de Protección de Datos (DPO) y para ejercer derechos: gutiajs@gmail.com.",
          },
        ],
      },
      {
        id: "data",
        title: "2. Datos que recopilamos",
        blocks: [
          {
            kind: "p",
            text: "Recopilamos solo los datos necesarios para operar energyOS. Las categorías siguientes reflejan lo que el código de la aplicación recopila y almacena actualmente.",
          },
          { kind: "sub", text: "Cuenta y perfil" },
          {
            kind: "ul",
            items: [
              "Datos de autenticación: correo electrónico, contraseña (gestionada por Firebase Authentication; energyOS no tiene acceso a la contraseña en texto plano), UID de Firebase, proveedor de inicio de sesión (correo/contraseña o Google) y, al iniciar sesión con Google, el nombre, correo y foto proporcionados por Google.",
              "Datos de perfil: nombre visible, nombre de usuario (@), foto de perfil, imagen de banner, biografía, logros destacados, decoraciones y escudos equipados, racha actual y récord, XP, nivel, liga, rol de la cuenta (usuario/administrador) y fechas de creación y última actividad.",
              "Preferencias y ajustes: idioma, zona horaria, tema, preferencias de notificación y sonido, horarios de sueño y enfoque, recordatorios, monedas, estado de onboarding y periodos de modo vacaciones.",
              "Visibilidad para otros usuarios: los usuarios autenticados pueden ver tu nombre visible, @, foto, biografía, logros, racha, XP, liga, insignia Premium y los grupos en los que comparten participación. Tu correo electrónico no se muestra a otros usuarios.",
            ],
          },
          { kind: "sub", text: "Rutina, bienestar y productividad" },
          {
            kind: "ul",
            items: [
              "Check-ins diarios: fecha, horas de sueño, minutos de estudio y entrenamiento y nivel de energía (1 a 5); registro diario de la misión de sueño (fecha del check-in).",
              "Hábitos y metas: nombres, iconos, horarios y frecuencias, completados diarios y registros de progreso.",
              "Tareas y planificación: tareas diarias e historial, categorías, etiquetas, elementos del plan semanal y ocurrencias (título, notas, fecha, hora, duración y finalización), tarjetas del kanban (título, descripción, estado, prioridad, fecha límite, etiquetas, responsable e imágenes adjuntas).",
              "Enfoque: sesiones de enfoque (inicio, fin, duración, pausas, energía/aura seleccionada y eventos), participación en salas de enfoque (sala, código, participantes, solicitudes de ingreso y presencia) y progreso del jardín.",
              "Informes e insights: informes semanales, resúmenes mensuales, historial de recaps e insights generados automáticamente a partir de tus registros.",
              "Gamificación y tienda: XP, monedas, logros, artículos comprados (auras, decoraciones, escudos, pociones), solicitudes de compra y uso de artículos.",
            ],
          },
          { kind: "sub", text: "Funciones sociales" },
          {
            kind: "ul",
            items: [
              "Amistades y búsqueda: lista de amigos y solicitudes, búsqueda por nombre o @. La búsqueda devuelve nombre, @, foto, decoración equipada, racha y estado Premium.",
              "Mensajes directos: contenido de texto, archivos adjuntos (imágenes, videos y documentos con nombre, tipo, tamaño y duración), respuestas, ediciones, reacciones, mensajes fijados y confirmaciones de lectura.",
              "Grupos y ligas: nombre, descripción, emoji/avatar, visibilidad (público o privado), miembros, roles, invitaciones, mensajes del grupo, reacciones, fijados, lecturas, misiones semanales, hitos, contribuciones, participación en ligas y clasificaciones.",
            ],
          },
          { kind: "sub", text: "Premium y pagos" },
          {
            kind: "ul",
            items: [
              "Suscripción: plan (mensual o anual), estado, inicio, próxima cobranza, acceso hasta, IDs de suscripción/pedido del proveedor, correo del comprador, estado de pago e ID de cliente del proveedor.",
              "Historial de pagos: eventos de webhook recibidos de Kiwify, incluido el payload completo enviado por ella (que puede contener nombre, correo, teléfono, documento y datos del pedido, según lo que envíe Kiwify).",
              "Vinculación de compra por correo: correo del comprador, fecha de verificación, código de verificación almacenado solo como hash, intentos y registros de solicitud (límite de tasa).",
              "energyOS no recibe ni almacena datos completos de tarjetas de crédito o débito; el pago lo procesa Kiwify.",
            ],
          },
          { kind: "sub", text: "Google Calendar (opcional, solo Premium)" },
          {
            kind: "p",
            text: "Los detalles completos están en la sección “Google Calendar y Uso Limitado”.",
          },
          { kind: "sub", text: "Datos técnicos, cookies y almacenamiento local" },
          {
            kind: "ul",
            items: [
              "Registros del servidor: la aplicación está alojada en Vercel, que puede procesar dirección IP, user-agent y metadatos de solicitud en registros de ejecución y seguridad.",
              "Notificaciones push: endpoint del servicio push del navegador/dispositivo, claves de cifrado (p256dh y auth), user-agent, nombre del dispositivo, fechas de uso, contadores de fallos y eventos de interacción (apertura, clic, descarte) de recordatorios Premium.",
              "Almacenamiento en el navegador: cookie de sesión energyos_session (indicador de sesión, 7 días), tokens de autenticación de Firebase y preferencias locales (tema, idioma, sonido, permiso de notificación, tour/onboarding y estado de la app).",
              "No utilizamos herramientas de analítica, píxeles ni rastreadores de terceros: la aplicación no carga Google Analytics ni scripts publicitarios.",
            ],
          },
          { kind: "sub", text: "Datos recibidos de terceros" },
          {
            kind: "ul",
            items: [
              "Google: al iniciar sesión con Google, recibimos el nombre, correo, foto y UID de la cuenta de Google.",
              "Kiwify: al contratar Premium, recibimos datos de la compra y de la suscripción por webhook.",
              "Google Calendar: al conectar tu cuenta, leemos, creamos, editamos y eliminamos eventos y datos del calendario según los permisos autorizados y las acciones que realices.",
            ],
          },
        ],
      },
      {
        id: "purposes",
        title: "3. Para qué utilizamos los datos",
        blocks: [
          { kind: "p", text: "Utilizamos los datos para:" },
          {
            kind: "ul",
            items: [
              "Crear y mantener tu cuenta, autenticar tu acceso y sincronizar preferencias (ejecución de contrato).",
              "Proporcionar las funciones de la app: check-ins, hábitos, metas, tareas, planificación, kanban, enfoque, jardín, informes, insights, logros, tienda y ligas (ejecución de contrato).",
              "Operar funciones sociales: amigos, mensajes, grupos, clasificaciones y salas de enfoque (ejecución de contrato).",
              "Procesar Premium, otorgar y finalizar el acceso según el estado de la suscripción y conservar registros de compra (ejecución de contrato y obligaciones legales).",
              "Enviar correos transaccionales: restablecimiento de contraseña (Firebase) y código de verificación para vincular una compra realizada con otro correo (Resend).",
              "Enviar notificaciones en la app y notificaciones push que hayas activado, incluidos recordatorios Premium (ejecución de contrato/consentimiento, según corresponda).",
              "Sincronizar con Google Calendar solo cuando conectas tu cuenta (consentimiento, revocable en cualquier momento).",
              "Garantizar seguridad, prevenir fraude y abuso, moderar grupos y aplicar los Términos de Uso (interés legítimo y obligaciones legales).",
              "Responder solicitudes de soporte y de ejercicio de derechos (consentimiento/interés legítimo).",
            ],
          },
          {
            kind: "p",
            text: "No utilizamos tus datos para publicidad conductual ni vendemos datos personales. El único contenido promocional mostrado es un video institucional de la propia energyOS presentado a usuarios del plan gratuito tras las sesiones de enfoque; no hay anuncios de redes publicitarias de terceros.",
          },
        ],
      },
      {
        id: "sharing",
        title: "4. Con quién compartimos",
        blocks: [
          {
            kind: "p",
            text: "Compartimos datos solo con los proveedores necesarios para operar el servicio y con otros usuarios cuando utilizas funciones sociales:",
          },
          {
            kind: "ul",
            items: [
              "Google / Firebase Authentication: autenticación e inicio de sesión con Google. Recibe correo, contraseña (gestionada por él), nombre, foto y tokens; procesa datos en EE. UU. y otros países.",
              "Google Calendar API: solo para usuarios Premium que conectan su cuenta; lectura, creación, edición y eliminación de eventos del calendario principal cuando gestionas eventos desde energyOS, y creación/gestión del calendario dedicado “energyOS”.",
              "Neon: base de datos PostgreSQL alojada en AWS en us-east-2 (Ohio, Estados Unidos), donde se almacenan los datos de la aplicación.",
              "Vercel: alojamiento de la aplicación y ejecución de rutas de API; puede procesar registros de acceso y error.",
              "Cloudinary: almacenamiento de imágenes y archivos subidos (fotos de perfil y banners, iconos, adjuntos de mensajes e imágenes de tareas).",
              "Kiwify: checkout, cobranza recurrente, cancelación y reembolsos de Premium; recibe los datos ingresados en el checkout y envía eventos de pago a energyOS.",
              "Resend: envío del correo con el código de verificación en el flujo de vinculación de compra.",
              "Servicios push del navegador/sistema operativo: entrega de notificaciones push que activaste; reciben el endpoint y el contenido cifrado de la notificación.",
              "Sentry: monitorización de errores y rendimiento; recibe eventos de error, stack traces, datos técnicos del dispositivo e identificador interno del usuario (nunca correo, nombre o contenido de mensajes).",
              "PostHog: analítica de producto; recibe eventos de uso (p. ej. foco iniciado/finalizado, recompensas, visualizaciones de páginas), identificador interno del usuario y datos técnicos del dispositivo. Los textos de formularios y campos de entrada están enmascarados, y no se envía correo, nombre, bio ni datos de sueño.",
              "Otros usuarios: según el uso de la app, los datos de perfil, mensajes, participación en grupos, ligas y clasificaciones pueden ser visibles para amigos, miembros de grupos u otros usuarios autenticados. Los grupos públicos pueden encontrarse y accederse según las reglas de la app.",
              "Autoridades públicas: cuando lo exija la ley o una orden judicial.",
            ],
          },
          {
            kind: "p",
            text: "No vendemos datos personales. La lista anterior cubre todos los subprocesadores utilizados actualmente por el servicio; cada proveedor está contratado con obligaciones de protección de datos compatibles con la LGPD.",
          },
        ],
      },
      {
        id: "google-calendar",
        title: "5. Google Calendar y Uso Limitado",
        blocks: [
          {
            kind: "p",
            text: "La sincronización con Google Calendar es opcional, exclusiva para suscriptores Premium y solo ocurre después de que autorizas el acceso en la pantalla de consentimiento de Google.",
          },
          { kind: "p", text: "Permisos solicitados:" },
          {
            kind: "ul",
            items: [
              "openid y email: identificar la cuenta de Google conectada (correo).",
              "calendar.events: leer, crear, editar y eliminar eventos de tu calendario principal.",
              "calendar.app.created: crear y gestionar un calendario secundario dedicado llamado “energyOS” y los eventos creados en él por energyOS.",
            ],
          },
          { kind: "sub", text: "Qué se lee" },
          {
            kind: "ul",
            items: [
              "Eventos de tu calendario principal de Google, inicialmente en el rango de 366 días antes a 366 días después de la conexión, y luego de forma incremental mediante el token de sincronización.",
              "Para cada evento, almacenamos una copia local con título, descripción, inicio, fin, indicador de día completo, recurrencia, enlace del evento, estado y el JSON sin procesar devuelto por la API de Google, que puede incluir ubicación, organizador, asistentes, recordatorios y otros campos enviados por Google.",
              "Estos eventos se muestran solo a ti en las pantallas de planificación de energyOS, donde puedes editarlos o eliminarlos cuando hayas autorizado el permiso calendar.events.",
            ],
          },
          { kind: "sub", text: "Qué se crea" },
          {
            kind: "ul",
            items: [
              "Un calendario secundario dedicado llamado “energyOS” en tu cuenta de Google.",
              "Eventos en ese calendario para elementos del plan semanal que tengan fecha, con título, nota/descripción, fecha y hora, marca de finalización y recordatorios desactivados. En el estado actual del código, solo se envían elementos del plan semanal a Google Calendar.",
              "Las actualizaciones y eliminaciones de esos eventos en el calendario “energyOS” acompañan los cambios realizados en energyOS. Los eventos creados desde Planificación también pueden insertarse, editarse o eliminarse directamente en tu calendario principal de Google, según las acciones que realices.",
            ],
          },
          { kind: "sub", text: "Qué se almacena en energyOS" },
          {
            kind: "ul",
            items: [
              "Tokens de acceso y de actualización (refresh token) de Google, cifrados en reposo con AES-256-GCM.",
              "Correo de la cuenta de Google, ID del calendario “energyOS”, token de sincronización incremental, estado y errores de la última sincronización y preferencia de pausa.",
              "Mapeo entre elementos de energyOS e IDs de eventos de Google, la copia local de los eventos del calendario principal descrita arriba y los permisos concedidos por tu cuenta de Google (para verificar si la edición está autorizada).",
            ],
          },
          { kind: "sub", text: "Cómo desconectar" },
          {
            kind: "p",
            text: "Puedes pausar la sincronización o desconectar en cualquier momento en Ajustes > Integraciones > Google Calendar. Al desconectar, energyOS revoca el token en Google y elimina los tokens, el mapeo y los eventos importados almacenados en la base de datos. Los eventos ya creados en el calendario “energyOS” permanecen en tu cuenta de Google y puedes eliminarlos tú mismo en Google Calendar. También puedes revocar el acceso directamente en la configuración de seguridad de tu Cuenta de Google (myaccount.google.com/permissions).",
          },
          { kind: "sub", text: "Política de Datos de Usuario de los Servicios de API de Google y Uso Limitado" },
          {
            kind: "p",
            text: "El uso y la transferencia por parte de energyOS a cualquier otra aplicación de información recibida de las API de Google cumplirán con la Política de Datos de Usuario de los Servicios de API de Google, incluidos los requisitos de Uso Limitado.",
          },
          {
            kind: "p",
            text: "No utilizamos datos recibidos de las API de Google para publicidad, no los vendemos ni los transferimos a terceros, salvo cuando sea necesario para proporcionar o mejorar la funcionalidad de sincronización que solicitaste, para cumplir requisitos legales o de seguridad, o en caso de fusión/adquisición con aviso y continuidad de esta política. El acceso humano a estos datos es restringido y solo ocurre con tu consentimiento, por necesidad de seguridad/investigación, por exigencia legal o para uso interno con datos agregados/anónimos.",
          },
          {
            kind: "p",
            text: "Esta sección describe el uso que hacemos de los datos recibidos de las API de Google y está alineada con la configuración de la aplicación en Google Cloud Console.",
          },
        ],
      },
      {
        id: "storage",
        title: "6. Almacenamiento, seguridad y transferencia internacional",
        blocks: [
          {
            kind: "p",
            text: "Los datos se almacenan en una base PostgreSQL en Neon, alojada en AWS us-east-2 (Estados Unidos). Los archivos multimedia se guardan en Cloudinary. La aplicación está alojada en Vercel. El acceso a la base está restringido a la aplicación y a administradores autorizados, y las acciones administrativas sensibles se registran en un registro de auditoría.",
          },
          {
            kind: "p",
            text: "Medidas de seguridad: conexiones HTTPS/TLS, tokens OAuth de Google cifrados con AES-256-GCM, contraseñas gestionadas por Firebase Authentication, control de acceso por cuenta y cabeceras de seguridad HTTP. Ningún sistema es completamente seguro; en caso de incidente relevante, adoptaremos las medidas y comunicaciones exigidas por la LGPD.",
          },
          {
            kind: "p",
            text: "Transferencia internacional: algunos proveedores (Google/Firebase, Neon/AWS, Vercel, Cloudinary, Resend, Kiwify) procesan datos fuera de Brasil, incluido Estados Unidos. Estas transferencias se apoyan en los mecanismos contractuales y certificaciones adoptados por cada proveedor (como cláusulas contractuales estándar y el Data Privacy Framework, cuando corresponda), conforme al art. 33 de la LGPD.",
          },
        ],
      },
      {
        id: "retention",
        title: "7. Conservación",
        blocks: [
          {
            kind: "p",
            text: "Conservamos tus datos mientras tu cuenta esté activa y durante el tiempo necesario para prestar el servicio. Los datos de suscripción, pago y los registros de auditoría pueden conservarse tras el cierre de la cuenta para cumplir obligaciones legales, fiscales y regulatorias y para la defensa en procesos. Los tokens y datos de Google Calendar se eliminan cuando desconectas la integración.",
          },
          {
            kind: "p",
            text: "Las copias de seguridad y los registros del servidor siguen los plazos técnicos de los respectivos proveedores y se eliminan o anonimizan conforme a sus ciclos de retención. Los registros de auditoría administrativa se conservan durante el período necesario para la seguridad y la defensa de derechos.",
          },
        ],
      },
      {
        id: "deletion",
        title: "8. Eliminación de la cuenta y de los datos",
        blocks: [
          {
            kind: "p",
            text: "Puedes eliminar tu cuenta en Ajustes > Cuenta > Eliminar cuenta. En el estado actual del código, ese botón elimina solo el usuario en Firebase Authentication (credenciales de inicio de sesión). Los datos de la aplicación almacenados en la base de energyOS (perfil, check-ins, tareas, mensajes, suscripción, calendario, etc.) no se eliminan automáticamente con esa acción.",
          },
          {
            kind: "p",
            text: "Para solicitar la eliminación definitiva de todos tus datos, envía una solicitud a gutiajs@gmail.com usando el mismo correo de la cuenta. Antes de eliminar, desconecta Google Calendar en Ajustes > Integraciones si está conectado. Respondemos a las solicitudes de eliminación en un plazo de 15 días hábiles.",
          },
          {
            kind: "p",
            text: "Algunos datos pueden conservarse cuando exista obligación legal o para el ejercicio regular de derechos (por ejemplo, registros de pago y registros de auditoría).",
          },
        ],
      },
      {
        id: "rights",
        title: "9. Tus derechos (LGPD)",
        blocks: [
          { kind: "p", text: "Conforme a la LGPD (art. 18), puedes solicitar:" },
          {
            kind: "ul",
            items: [
              "Confirmación de la existencia de tratamiento.",
              "Acceso a tus datos.",
              "Corrección de datos incompletos, inexactos o desactualizados.",
              "Anonimización, bloqueo o eliminación de datos innecesarios, excesivos o tratados de forma contraria a la LGPD.",
              "Portabilidad de los datos a otro proveedor, previa solicitud expresa, observados los secretos comercial e industrial.",
              "Eliminación de los datos tratados con base en el consentimiento.",
              "Información sobre las entidades con las que compartimos datos.",
              "Información sobre la posibilidad de no otorgar consentimiento y sus consecuencias.",
              "Revocación del consentimiento en cualquier momento (por ejemplo, desconectando Google Calendar o desactivando las notificaciones push).",
              "Revisión de decisiones tomadas únicamente con base en tratamiento automatizado que afecten tus intereses; los insights e informes de la app son informativos y se generan a partir de tus registros.",
            ],
          },
          {
            kind: "p",
            text: "Para ejercer tus derechos, contáctanos en gutiajs@gmail.com. Podemos solicitar información para confirmar tu identidad antes de responder. También puedes reclamar ante la Autoridad Nacional de Protección de Datos de Brasil (ANPD).",
          },
        ],
      },
      {
        id: "children",
        title: "10. Menores de edad",
        blocks: [
          {
            kind: "p",
            text: "energyOS no está destinado a menores de 18 años. No recopilamos intencionalmente datos de niños ni adolescentes. Si identificamos una cuenta de un menor, podremos cerrarla y eliminar los datos.",
          },
        ],
      },
      {
        id: "cookies",
        title: "11. Cookies y almacenamiento local",
        blocks: [
          { kind: "p", text: "Utilizamos solo almacenamiento esencial y de preferencias:" },
          {
            kind: "ul",
            items: [
              "Cookie energyos_session: indica que hay una sesión activa en el navegador durante hasta 7 días; no contiene datos personales más allá de ese indicador.",
              "Firebase Authentication: almacena tokens de sesión en el navegador para mantener el inicio de sesión.",
              "localStorage: idioma, tema, preferencias de sonido y notificación, estado de tour/onboarding y datos locales de la app.",
              "No utilizamos cookies publicitarias, analítica ni rastreadores de terceros: la aplicación no carga Google Analytics ni píxeles de marketing.",
            ],
          },
          {
            kind: "p",
            text: "Puedes borrar cookies y datos del navegador en cualquier momento, pero eso cierra tu sesión y puede restablecer preferencias locales.",
          },
        ],
      },
      {
        id: "changes",
        title: "12. Cambios en esta política",
        blocks: [
          {
            kind: "p",
            text: "Podemos actualizar esta política para reflejar cambios en la app, en los proveedores o en la legislación. La versión vigente está siempre en esta página, con la fecha de actualización indicada en la parte superior. Los cambios relevantes podrán comunicarse en la app o por correo, cuando corresponda.",
          },
        ],
      },
      {
        id: "contact",
        title: "13. Contacto",
        blocks: [
          {
            kind: "p",
            text: "Dudas, solicitudes o reclamaciones sobre privacidad y protección de datos: gutiajs@gmail.com (también es el canal del DPO).",
          },
          {
            kind: "p",
            text: "Para cuestiones sobre la suscripción Premium, también puedes usar los canales de atención de Kiwify.",
          },
        ],
      },
    ],
  },
};
