import type { LegalDocument } from "./types";

export const TERMS: Record<"pt-BR" | "en" | "es", LegalDocument> = {
  "pt-BR": {
    eyebrow: "LEGAL · TERMOS",
    title: "Termos de Uso",
    updatedLabel: "Última atualização: 22 de dezembro de 2026",
    intro:
      "Estes Termos de Uso regulam o acesso e o uso do energyOS, incluindo as páginas públicas e as áreas autenticadas. Leia com atenção: ao criar uma conta ou usar o serviço, você concorda com estas regras e com a Política de Privacidade.",
    draftNotice:
      "Documento em revisão: os itens marcados com TODO serão confirmados antes da publicação final.",
    sections: [
      {
        id: "acceptance",
        title: "1. Aceitação e escopo",
        blocks: [
          {
            kind: "p",
            text: "Ao criar uma conta ou usar o energyOS, você declara que leu e aceita estes Termos de Uso e a Política de Privacidade. Se não concordar, não use o serviço.",
          },
          {
            kind: "p",
            text: "O energyOS é operado por TODO (razão social, CNPJ e endereço).",
          },
        ],
      },
      {
        id: "account",
        title: "2. Conta e responsabilidades",
        blocks: [
          {
            kind: "p",
            text: "Para usar as áreas autenticadas, você precisa criar uma conta com e-mail e senha ou por meio do login com Google. Você se compromete a fornecer informações verdadeiras e a manter suas credenciais em segurança.",
          },
          {
            kind: "p",
            text: "Você é responsável por todas as atividades realizadas na sua conta. Avise-nos imediatamente em caso de uso não autorizado.",
          },
          {
            kind: "p",
            text: "O energyOS é destinado a pessoas com TODO (idade mínima) anos ou mais. TODO: confirmar a idade mínima e eventuais requisitos de consentimento de responsáveis.",
          },
          {
            kind: "p",
            text: "Contas podem ser suspensas ou encerradas em caso de violação destes Termos, conforme a seção de suspensão e encerramento.",
          },
        ],
      },
      {
        id: "service",
        title: "3. O que o energyOS oferece",
        blocks: [
          {
            kind: "p",
            text: "O energyOS reúne ferramentas de rotina, bem-estar e produtividade: check-ins diários (sono, estudo, treino e energia), tarefas, hábitos, metas, planejamento semanal, kanban, sessões e salas de foco, jardim, relatórios, insights, gamificação, loja virtual, ligas, amigos, mensagens, grupos e, para assinantes Premium, recursos adicionais como temas, modo férias, espaços extras e sincronização com Google Calendar.",
          },
          {
            kind: "p",
            text: "As informações de sono, energia, foco e bem-estar exibidas pelo app são informativas e não constituem orientação médica, diagnóstico ou tratamento. Procure um profissional de saúde para questões médicas.",
          },
          {
            kind: "p",
            text: "O serviço pode ser alterado, atualizado ou descontinuado parcialmente. Faremos esforços razoáveis para manter o app disponível, mas não garantimos funcionamento ininterrupto ou livre de erros.",
          },
        ],
      },
      {
        id: "premium",
        title: "4. energyOS Premium: preços e cobrança",
        blocks: [
          { kind: "p", text: "O energyOS Premium é uma assinatura paga com dois planos:" },
          {
            kind: "ul",
            items: [
              "Mensal: R$ 20,00 por mês, com cobrança recorrente.",
              "Anual: R$ 200,00 por ano, com cobrança recorrente.",
            ],
          },
          {
            kind: "p",
            text: "Os preços vigentes são os exibidos na página Premium e no checkout da Kiwify no momento da contratação; em caso de divergência, prevalece o valor exibido no checkout antes da confirmação. TODO: confirmar os preços finais de produção e a política de reajuste.",
          },
          {
            kind: "p",
            text: "O pagamento, a cobrança recorrente, o cancelamento e o reembolso são processados pela Kiwify, conforme os termos e a política dela. O energyOS não armazena dados completos de cartão. O Premium é liberado após a confirmação do pagamento enviada pela Kiwify ao energyOS, o que pode levar alguns instantes.",
          },
          {
            kind: "p",
            text: "Se a renovação falhar, o acesso pode continuar até o fim do período já pago. Se você cancelar, o acesso continua até o fim do período pago e não há nova cobrança. Se a assinatura terminar, os benefícios Premium deixam de ficar disponíveis, mas seus dados e itens comprados com moedas permanecem.",
          },
          {
            kind: "p",
            text: "Os benefícios do Premium podem evoluir ao longo do tempo. Alterações não geram direito a reembolso proporcional, salvo quando exigido por lei ou pela política de reembolso aplicável.",
          },
          {
            kind: "p",
            text: "A sincronização com Google Calendar também está sujeita aos termos e às políticas do Google.",
          },
        ],
      },
      {
        id: "cancellation",
        title: "5. Cancelamento e reembolsos",
        blocks: [
          {
            kind: "p",
            text: "Você pode cancelar a assinatura pelos canais da Kiwify informados na compra (link/área do cliente enviados por ela). O cancelamento interrompe a renovação e mantém o acesso Premium até o fim do período já pago. TODO: confirmar se existe uma área do cliente configurada (NEXT_PUBLIC_KIWIFY_CUSTOMER_AREA_URL não está definida neste ambiente).",
          },
          {
            kind: "p",
            text: "Reembolsos: compras feitas pela internet têm direito de arrependimento em até 7 dias, conforme o art. 49 do Código de Defesa do Consumidor, contados da contratação. O pedido deve ser feito pelos canais da Kiwify, que processa o estorno. Após esse prazo, não há reembolso de períodos já utilizados, salvo disposição legal ou política da Kiwify mais favorável. TODO: confirmar a política de reembolso oficial da Kiwify e se há regras adicionais (ex.: reembolso proporcional).",
          },
          {
            kind: "p",
            text: "Em caso de reembolso ou contestação de pagamento (chargeback), o acesso Premium é encerrado.",
          },
        ],
      },
      {
        id: "acceptable-use",
        title: "6. Uso aceitável",
        blocks: [
          { kind: "p", text: "Ao usar o energyOS, você concorda em não:" },
          {
            kind: "ul",
            items: [
              "Violar leis ou direitos de terceiros, incluindo privacidade, propriedade intelectual e proteção de dados.",
              "Publicar ou enviar conteúdo ilegal, abusivo, ameaçador, assediador, discriminatório, de ódio, sexualmente explícito envolvendo menores ou de outra forma ofensivo.",
              "Praticar spam, phishing, fraude, personificação ou enganar outros usuários.",
              "Tentar acessar contas, áreas administrativas, sistemas ou dados de terceiros sem autorização, ou burlar limites, autenticação ou mecanismos de segurança.",
              "Automatizar acessos, fazer scraping, engenharia reversa ou interferir no funcionamento do serviço.",
              "Explorar falhas ou abusar de mecânicas de XP, moedas, loja, ligas, recompensas ou pagamentos.",
              "Enviar malware ou arquivos que possam prejudicar o serviço ou outros usuários.",
            ],
          },
          {
            kind: "p",
            text: "Você é responsável pelo conteúdo que envia, incluindo mensagens, anexos, nomes de grupos e imagens. Podemos remover conteúdo e suspender ou encerrar contas que violem estes Termos, inclusive por meio de moderação administrativa e registro de auditoria.",
          },
        ],
      },
      {
        id: "content",
        title: "7. Seu conteúdo e propriedade intelectual",
        blocks: [
          {
            kind: "p",
            text: "Você mantém a titularidade do conteúdo que cria e envia ao energyOS. Ao usar o serviço, você nos concede uma licença limitada, não exclusiva e gratuita para hospedar, armazenar, transmitir e exibir esse conteúdo apenas na medida necessária para operar o app e os recursos que você utiliza (por exemplo, exibir mensagens para amigos ou membros do grupo).",
          },
          {
            kind: "p",
            text: "A marca, o nome, o design, os textos, os gráficos, os ícones e o código do energyOS pertencem ao energyOS e/ou a seus licenciantes e não podem ser usados sem autorização.",
          },
        ],
      },
      {
        id: "third-parties",
        title: "8. Serviços de terceiros",
        blocks: [
          {
            kind: "p",
            text: "O energyOS utiliza serviços de terceiros, incluindo Google (login e Google Calendar), Kiwify (pagamentos), Cloudinary (mídia), Neon (banco de dados), Vercel (hospedagem), Resend (e-mails transacionais) e serviços de push do navegador. Esses serviços têm seus próprios termos e políticas de privacidade, e o uso deles está sujeito às regras correspondentes.",
          },
          {
            kind: "p",
            text: "Links para sites ou serviços de terceiros não implicam endosso e não somos responsáveis pelo conteúdo ou pelas práticas desses terceiros.",
          },
        ],
      },
      {
        id: "liability",
        title: "9. Limitação de responsabilidade",
        blocks: [
          {
            kind: "p",
            text: "O serviço é fornecido no estado em que se encontra. Na máxima extensão permitida pela lei, o energyOS não se responsabiliza por danos indiretos, lucros cessantes, perda de oportunidade ou perda de dados decorrentes de uso indevido, falhas de terceiros, interrupções de internet, caso fortuito ou força maior.",
          },
          {
            kind: "p",
            text: "Nada nestes Termos exclui ou limita direitos que não possam ser afastados por lei, especialmente os direitos do consumidor previstos na legislação brasileira e os direitos previstos na LGPD.",
          },
          {
            kind: "p",
            text: "Você é responsável pelo uso que faz do app e pelo conteúdo que compartilha, inclusive em interações com outros usuários.",
          },
        ],
      },
      {
        id: "termination",
        title: "10. Suspensão e encerramento",
        blocks: [
          {
            kind: "p",
            text: "Você pode deixar de usar o energyOS a qualquer momento e solicitar a exclusão da conta conforme a Política de Privacidade.",
          },
          {
            kind: "p",
            text: "Podemos suspender ou encerrar sua conta ou acesso, total ou parcialmente, em caso de violação destes Termos, risco de segurança, fraude, abuso ou por determinação legal, sem prejuízo de outras medidas cabíveis.",
          },
          {
            kind: "p",
            text: "Se a sua assinatura Premium for cancelada ou encerrada, as regras de acesso até o fim do período pago continuam aplicáveis, salvo encerramento por violação destes Termos.",
          },
        ],
      },
      {
        id: "changes",
        title: "11. Alterações dos termos",
        blocks: [
          {
            kind: "p",
            text: "Podemos alterar estes Termos a qualquer momento. A versão atual será sempre publicada nesta página, com a data de atualização. O uso continuado do serviço após a publicação significa aceitação dos Termos atualizados. Se não concordar, interrompa o uso.",
          },
        ],
      },
      {
        id: "law",
        title: "12. Legislação e foro",
        blocks: [
          {
            kind: "p",
            text: "Estes Termos são regidos pelas leis da República Federativa do Brasil, incluindo o Código de Defesa do Consumidor e a LGPD. Fica eleito o foro da comarca de TODO (cidade/UF) para dirimir controvérsias, sem prejuízo do direito do consumidor de acionar o foro do seu domicílio. TODO: confirmar foro e dados da pessoa jurídica responsável.",
          },
        ],
      },
      {
        id: "contact",
        title: "13. Contato",
        blocks: [
          {
            kind: "p",
            text: "Para dúvidas sobre estes Termos, suporte ou questões sobre o Premium, entre em contato pelo e-mail TODO (e-mail de contato). Para assuntos de pagamento, você também pode usar os canais de atendimento da Kiwify.",
          },
        ],
      },
    ],
  },

  en: {
    eyebrow: "LEGAL · TERMS",
    title: "Terms of Use",
    updatedLabel: "Last updated: December 22, 2026",
    intro:
      "These Terms of Use govern access to and use of energyOS, including public pages and authenticated areas. Please read them carefully: by creating an account or using the service, you agree to these rules and to the Privacy Policy.",
    draftNotice:
      "Draft under review: items marked TODO will be confirmed before final publication.",
    sections: [
      {
        id: "acceptance",
        title: "1. Acceptance and scope",
        blocks: [
          {
            kind: "p",
            text: "By creating an account or using energyOS, you confirm that you have read and accept these Terms of Use and the Privacy Policy. If you do not agree, do not use the service.",
          },
          {
            kind: "p",
            text: "energyOS is operated by TODO (legal name, registration number and address).",
          },
        ],
      },
      {
        id: "account",
        title: "2. Account and responsibilities",
        blocks: [
          {
            kind: "p",
            text: "To use authenticated areas, you must create an account with email and password or sign in with Google. You agree to provide accurate information and keep your credentials secure.",
          },
          {
            kind: "p",
            text: "You are responsible for all activity carried out on your account. Notify us immediately of any unauthorized use.",
          },
          {
            kind: "p",
            text: "energyOS is intended for people aged TODO (minimum age) or older. TODO: confirm the minimum age and any guardian consent requirements.",
          },
          {
            kind: "p",
            text: "Accounts may be suspended or terminated for violations of these Terms, as described in the suspension and termination section.",
          },
        ],
      },
      {
        id: "service",
        title: "3. What energyOS provides",
        blocks: [
          {
            kind: "p",
            text: "energyOS brings together routine, wellness and productivity tools: daily check-ins (sleep, study, training and energy), tasks, habits, goals, weekly planning, kanban, focus sessions and rooms, garden, reports, insights, gamification, store, leagues, friends, messages, groups and, for Premium subscribers, additional features such as themes, vacation mode, extra slots and Google Calendar sync.",
          },
          {
            kind: "p",
            text: "Sleep, energy, focus and wellness information shown in the app is informational and does not constitute medical advice, diagnosis or treatment. Consult a healthcare professional for medical questions.",
          },
          {
            kind: "p",
            text: "The service may be changed, updated or partially discontinued. We will make reasonable efforts to keep the app available, but we do not guarantee uninterrupted or error-free operation.",
          },
        ],
      },
      {
        id: "premium",
        title: "4. energyOS Premium: price and billing",
        blocks: [
          { kind: "p", text: "energyOS Premium is a paid subscription with two plans:" },
          {
            kind: "ul",
            items: [
              "Monthly: BRL 20.00 per month, recurring billing.",
              "Annual: BRL 200.00 per year, recurring billing.",
            ],
          },
          {
            kind: "p",
            text: "Current prices are those displayed on the Premium page and at Kiwify checkout at the time of purchase; if they differ, the amount shown at checkout before confirmation prevails. TODO: confirm final production prices and the price adjustment policy.",
          },
          {
            kind: "p",
            text: "Payment, recurring billing, cancellation and refunds are processed by Kiwify under its terms and policy. energyOS does not store full card data. Premium is activated after Kiwify sends payment confirmation to energyOS, which may take a few moments.",
          },
          {
            kind: "p",
            text: "If renewal fails, access may continue until the end of the period already paid. If you cancel, access continues until the end of the paid period and no new charge is made. If the subscription ends, Premium benefits stop being available, but your data and items purchased with coins remain.",
          },
          {
            kind: "p",
            text: "Premium benefits may evolve over time. Changes do not create a right to a pro-rata refund, except where required by law or by the applicable refund policy.",
          },
          {
            kind: "p",
            text: "Google Calendar sync is also subject to Google's terms and policies.",
          },
        ],
      },
      {
        id: "cancellation",
        title: "5. Cancellation and refunds",
        blocks: [
          {
            kind: "p",
            text: "You can cancel the subscription through the Kiwify channels provided at purchase (the link/customer area sent by Kiwify). Cancellation stops renewal and keeps Premium access until the end of the period already paid. TODO: confirm whether a customer area is configured (NEXT_PUBLIC_KIWIFY_CUSTOMER_AREA_URL is not set in this environment).",
          },
          {
            kind: "p",
            text: "Refunds: online purchases have a 7-day right of withdrawal under art. 49 of the Brazilian Consumer Protection Code, counted from the purchase. The request must be made through Kiwify's channels, which processes the refund. After this period, there is no refund for periods already used, unless required by law or by a more favorable Kiwify policy. TODO: confirm Kiwify's official refund policy and whether additional rules apply (e.g. pro-rata refunds).",
          },
          {
            kind: "p",
            text: "In case of a refund or payment dispute (chargeback), Premium access is terminated.",
          },
        ],
      },
      {
        id: "acceptable-use",
        title: "6. Acceptable use",
        blocks: [
          { kind: "p", text: "When using energyOS, you agree not to:" },
          {
            kind: "ul",
            items: [
              "Violate laws or third-party rights, including privacy, intellectual property and data protection.",
              "Post or send illegal, abusive, threatening, harassing, discriminatory, hateful, sexually explicit content involving minors, or otherwise offensive content.",
              "Engage in spam, phishing, fraud, impersonation or deceive other users.",
              "Attempt to access accounts, administrative areas, systems or third-party data without authorization, or bypass limits, authentication or security mechanisms.",
              "Automate access, scrape, reverse engineer or interfere with the operation of the service.",
              "Exploit bugs or abuse XP, coins, store, league, reward or payment mechanics.",
              "Send malware or files that may harm the service or other users.",
            ],
          },
          {
            kind: "p",
            text: "You are responsible for the content you send, including messages, attachments, group names and images. We may remove content and suspend or terminate accounts that violate these Terms, including through administrative moderation and audit logging.",
          },
        ],
      },
      {
        id: "content",
        title: "7. Your content and intellectual property",
        blocks: [
          {
            kind: "p",
            text: "You retain ownership of the content you create and send to energyOS. By using the service, you grant us a limited, non-exclusive, royalty-free license to host, store, transmit and display that content only to the extent necessary to operate the app and the features you use (for example, showing messages to friends or group members).",
          },
          {
            kind: "p",
            text: "The energyOS brand, name, design, texts, graphics, icons and code belong to energyOS and/or its licensors and may not be used without authorization.",
          },
        ],
      },
      {
        id: "third-parties",
        title: "8. Third-party services",
        blocks: [
          {
            kind: "p",
            text: "energyOS uses third-party services, including Google (sign-in and Google Calendar), Kiwify (payments), Cloudinary (media), Neon (database), Vercel (hosting), Resend (transactional emails) and browser push services. These services have their own terms and privacy policies, and their use is subject to those rules.",
          },
          {
            kind: "p",
            text: "Links to third-party sites or services do not imply endorsement, and we are not responsible for their content or practices.",
          },
        ],
      },
      {
        id: "liability",
        title: "9. Limitation of liability",
        blocks: [
          {
            kind: "p",
            text: "The service is provided as is. To the maximum extent permitted by law, energyOS is not liable for indirect damages, lost profits, lost opportunities or data loss resulting from misuse, third-party failures, internet interruptions, fortuitous events or force majeure.",
          },
          {
            kind: "p",
            text: "Nothing in these Terms excludes or limits rights that cannot be waived by law, especially consumer rights under Brazilian law and rights under the LGPD.",
          },
          {
            kind: "p",
            text: "You are responsible for your use of the app and for the content you share, including in interactions with other users.",
          },
        ],
      },
      {
        id: "termination",
        title: "10. Suspension and termination",
        blocks: [
          {
            kind: "p",
            text: "You may stop using energyOS at any time and request account deletion in accordance with the Privacy Policy.",
          },
          {
            kind: "p",
            text: "We may suspend or terminate your account or access, in whole or in part, in case of violation of these Terms, security risk, fraud, abuse or legal requirement, without prejudice to other applicable measures.",
          },
          {
            kind: "p",
            text: "If your Premium subscription is canceled or terminated, the rules for access until the end of the paid period continue to apply, unless termination results from a violation of these Terms.",
          },
        ],
      },
      {
        id: "changes",
        title: "11. Changes to the terms",
        blocks: [
          {
            kind: "p",
            text: "We may change these Terms at any time. The current version will always be published on this page with the update date. Continued use of the service after publication means acceptance of the updated Terms. If you do not agree, stop using the service.",
          },
        ],
      },
      {
        id: "law",
        title: "12. Governing law and venue",
        blocks: [
          {
            kind: "p",
            text: "These Terms are governed by the laws of the Federative Republic of Brazil, including the Consumer Protection Code and the LGPD. The courts of TODO (city/state) are elected to settle disputes, without prejudice to the consumer's right to bring proceedings in their own domicile. TODO: confirm venue and legal entity details.",
          },
        ],
      },
      {
        id: "contact",
        title: "13. Contact",
        blocks: [
          {
            kind: "p",
            text: "For questions about these Terms, support or Premium matters, contact us at TODO (contact email). For payment matters, you may also use Kiwify's support channels.",
          },
        ],
      },
    ],
  },

  es: {
    eyebrow: "LEGAL · TÉRMINOS",
    title: "Términos de Uso",
    updatedLabel: "Última actualización: 22 de diciembre de 2026",
    intro:
      "Estos Términos de Uso regulan el acceso y el uso de energyOS, incluidas las páginas públicas y las áreas autenticadas. Léelos con atención: al crear una cuenta o usar el servicio, aceptas estas reglas y la Política de Privacidad.",
    draftNotice:
      "Documento en revisión: los elementos marcados como TODO se confirmarán antes de la publicación final.",
    sections: [
      {
        id: "acceptance",
        title: "1. Aceptación y alcance",
        blocks: [
          {
            kind: "p",
            text: "Al crear una cuenta o usar energyOS, declaras que has leído y aceptas estos Términos de Uso y la Política de Privacidad. Si no estás de acuerdo, no utilices el servicio.",
          },
          {
            kind: "p",
            text: "energyOS es operado por TODO (razón social, número de registro y dirección).",
          },
        ],
      },
      {
        id: "account",
        title: "2. Cuenta y responsabilidades",
        blocks: [
          {
            kind: "p",
            text: "Para usar las áreas autenticadas, debes crear una cuenta con correo y contraseña o iniciar sesión con Google. Te comprometes a proporcionar información veraz y a mantener tus credenciales seguras.",
          },
          {
            kind: "p",
            text: "Eres responsable de todas las actividades realizadas en tu cuenta. Notifícanos de inmediato en caso de uso no autorizado.",
          },
          {
            kind: "p",
            text: "energyOS está destinado a personas de TODO (edad mínima) años o más. TODO: confirmar la edad mínima y los posibles requisitos de consentimiento de tutores.",
          },
          {
            kind: "p",
            text: "Las cuentas pueden suspenderse o cerrarse por violaciones de estos Términos, conforme a la sección de suspensión y cierre.",
          },
        ],
      },
      {
        id: "service",
        title: "3. Qué ofrece energyOS",
        blocks: [
          {
            kind: "p",
            text: "energyOS reúne herramientas de rutina, bienestar y productividad: check-ins diarios (sueño, estudio, entrenamiento y energía), tareas, hábitos, metas, planificación semanal, kanban, sesiones y salas de enfoque, jardín, informes, insights, gamificación, tienda, ligas, amigos, mensajes, grupos y, para suscriptores Premium, funciones adicionales como temas, modo vacaciones, espacios extra y sincronización con Google Calendar.",
          },
          {
            kind: "p",
            text: "La información sobre sueño, energía, enfoque y bienestar que muestra la app es informativa y no constituye orientación médica, diagnóstico ni tratamiento. Consulta a un profesional de la salud para cuestiones médicas.",
          },
          {
            kind: "p",
            text: "El servicio puede modificarse, actualizarse o descontinuarse parcialmente. Haremos esfuerzos razonables para mantener la app disponible, pero no garantizamos un funcionamiento ininterrumpido ni libre de errores.",
          },
        ],
      },
      {
        id: "premium",
        title: "4. energyOS Premium: precios y cobranza",
        blocks: [
          { kind: "p", text: "energyOS Premium es una suscripción paga con dos planes:" },
          {
            kind: "ul",
            items: [
              "Mensual: BRL 20,00 al mes, con cobranza recurrente.",
              "Anual: BRL 200,00 al año, con cobranza recurrente.",
            ],
          },
          {
            kind: "p",
            text: "Los precios vigentes son los mostrados en la página Premium y en el checkout de Kiwify al momento de la contratación; en caso de discrepancia, prevalece el valor mostrado en el checkout antes de la confirmación. TODO: confirmar los precios finales de producción y la política de ajuste de precios.",
          },
          {
            kind: "p",
            text: "El pago, la cobranza recurrente, la cancelación y el reembolso los procesa Kiwify, conforme a sus términos y política. energyOS no almacena datos completos de tarjeta. Premium se activa tras la confirmación de pago enviada por Kiwify a energyOS, lo que puede tardar algunos instantes.",
          },
          {
            kind: "p",
            text: "Si falla la renovación, el acceso puede continuar hasta el final del periodo ya pagado. Si cancelas, el acceso continúa hasta el final del periodo pagado y no se realiza un nuevo cobro. Si la suscripción termina, los beneficios Premium dejan de estar disponibles, pero tus datos y los artículos comprados con monedas permanecen.",
          },
          {
            kind: "p",
            text: "Los beneficios Premium pueden evolucionar con el tiempo. Los cambios no generan derecho a un reembolso proporcional, salvo cuando lo exija la ley o la política de reembolso aplicable.",
          },
          {
            kind: "p",
            text: "La sincronización con Google Calendar también está sujeta a los términos y políticas de Google.",
          },
        ],
      },
      {
        id: "cancellation",
        title: "5. Cancelación y reembolsos",
        blocks: [
          {
            kind: "p",
            text: "Puedes cancelar la suscripción por los canales de Kiwify informados en la compra (enlace/área del cliente enviados por ella). La cancelación interrumpe la renovación y mantiene el acceso Premium hasta el final del periodo ya pagado. TODO: confirmar si existe un área del cliente configurada (NEXT_PUBLIC_KIWIFY_CUSTOMER_AREA_URL no está definida en este entorno).",
          },
          {
            kind: "p",
            text: "Reembolsos: las compras realizadas por internet tienen derecho de arrepentimiento en hasta 7 días, conforme al art. 49 del Código de Defensa del Consumidor de Brasil, contados desde la contratación. La solicitud debe hacerse por los canales de Kiwify, que procesa el reembolso. Pasado ese plazo, no hay reembolso de periodos ya utilizados, salvo disposición legal o política de Kiwify más favorable. TODO: confirmar la política oficial de reembolso de Kiwify y si existen reglas adicionales (p. ej. reembolso proporcional).",
          },
          {
            kind: "p",
            text: "En caso de reembolso o disputa de pago (chargeback), el acceso Premium se cierra.",
          },
        ],
      },
      {
        id: "acceptable-use",
        title: "6. Uso aceptable",
        blocks: [
          { kind: "p", text: "Al usar energyOS, aceptas no:" },
          {
            kind: "ul",
            items: [
              "Violar leyes o derechos de terceros, incluidos privacidad, propiedad intelectual y protección de datos.",
              "Publicar o enviar contenido ilegal, abusivo, amenazante, acosador, discriminatorio, de odio, sexualmente explícito con menores u ofensivo de cualquier otra forma.",
              "Realizar spam, phishing, fraude, suplantación de identidad o engañar a otros usuarios.",
              "Intentar acceder sin autorización a cuentas, áreas administrativas, sistemas o datos de terceros, o eludir límites, autenticación o mecanismos de seguridad.",
              "Automatizar accesos, hacer scraping, ingeniería inversa o interferir en el funcionamiento del servicio.",
              "Explotar fallos o abusar de mecánicas de XP, monedas, tienda, ligas, recompensas o pagos.",
              "Enviar malware o archivos que puedan perjudicar al servicio o a otros usuarios.",
            ],
          },
          {
            kind: "p",
            text: "Eres responsable del contenido que envías, incluidos mensajes, adjuntos, nombres de grupos e imágenes. Podemos eliminar contenido y suspender o cerrar cuentas que violen estos Términos, incluso mediante moderación administrativa y registro de auditoría.",
          },
        ],
      },
      {
        id: "content",
        title: "7. Tu contenido y propiedad intelectual",
        blocks: [
          {
            kind: "p",
            text: "Conservas la titularidad del contenido que creas y envías a energyOS. Al usar el servicio, nos concedes una licencia limitada, no exclusiva y gratuita para alojar, almacenar, transmitir y mostrar ese contenido solo en la medida necesaria para operar la app y las funciones que utilizas (por ejemplo, mostrar mensajes a amigos o miembros del grupo).",
          },
          {
            kind: "p",
            text: "La marca, el nombre, el diseño, los textos, los gráficos, los iconos y el código de energyOS pertenecen a energyOS y/o a sus licenciantes y no pueden usarse sin autorización.",
          },
        ],
      },
      {
        id: "third-parties",
        title: "8. Servicios de terceros",
        blocks: [
          {
            kind: "p",
            text: "energyOS utiliza servicios de terceros, incluidos Google (inicio de sesión y Google Calendar), Kiwify (pagos), Cloudinary (multimedia), Neon (base de datos), Vercel (alojamiento), Resend (correos transaccionales) y servicios push del navegador. Estos servicios tienen sus propios términos y políticas de privacidad, y su uso está sujeto a esas reglas.",
          },
          {
            kind: "p",
            text: "Los enlaces a sitios o servicios de terceros no implican respaldo y no somos responsables de su contenido o prácticas.",
          },
        ],
      },
      {
        id: "liability",
        title: "9. Limitación de responsabilidad",
        blocks: [
          {
            kind: "p",
            text: "El servicio se proporciona tal cual. En la máxima medida permitida por la ley, energyOS no se responsabiliza por daños indirectos, lucro cesante, pérdida de oportunidad o pérdida de datos derivados de uso indebido, fallos de terceros, interrupciones de internet, caso fortuito o fuerza mayor.",
          },
          {
            kind: "p",
            text: "Nada en estos Términos excluye o limita derechos que no puedan renunciarse por ley, especialmente los derechos del consumidor previstos en la legislación brasileña y los derechos previstos en la LGPD.",
          },
          {
            kind: "p",
            text: "Eres responsable del uso que haces de la app y del contenido que compartes, incluso en interacciones con otros usuarios.",
          },
        ],
      },
      {
        id: "termination",
        title: "10. Suspensión y cierre",
        blocks: [
          {
            kind: "p",
            text: "Puedes dejar de usar energyOS en cualquier momento y solicitar la eliminación de la cuenta conforme a la Política de Privacidad.",
          },
          {
            kind: "p",
            text: "Podemos suspender o cerrar tu cuenta o acceso, total o parcialmente, en caso de violación de estos Términos, riesgo de seguridad, fraude, abuso o por determinación legal, sin perjuicio de otras medidas aplicables.",
          },
          {
            kind: "p",
            text: "Si tu suscripción Premium se cancela o se cierra, siguen aplicándose las reglas de acceso hasta el final del periodo pagado, salvo cierre por violación de estos Términos.",
          },
        ],
      },
      {
        id: "changes",
        title: "11. Cambios en los términos",
        blocks: [
          {
            kind: "p",
            text: "Podemos modificar estos Términos en cualquier momento. La versión actual siempre se publicará en esta página, con la fecha de actualización. El uso continuado del servicio tras la publicación implica la aceptación de los Términos actualizados. Si no estás de acuerdo, interrumpe el uso.",
          },
        ],
      },
      {
        id: "law",
        title: "12. Legislación y jurisdicción",
        blocks: [
          {
            kind: "p",
            text: "Estos Términos se rigen por las leyes de la República Federativa del Brasil, incluidos el Código de Defensa del Consumidor y la LGPD. Se elige el fuero de TODO (ciudad/estado) para resolver controversias, sin perjuicio del derecho del consumidor a acudir al fuero de su domicilio. TODO: confirmar el fuero y los datos de la persona jurídica responsable.",
          },
        ],
      },
      {
        id: "contact",
        title: "13. Contacto",
        blocks: [
          {
            kind: "p",
            text: "Para dudas sobre estos Términos, soporte o cuestiones sobre Premium, contáctanos en TODO (correo de contacto). Para asuntos de pago, también puedes usar los canales de atención de Kiwify.",
          },
        ],
      },
    ],
  },
};
