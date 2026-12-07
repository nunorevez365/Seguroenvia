package pt.regrafeliz.seguroenvio;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.activation.CommandMap;
import javax.activation.MailcapCommandMap;
import javax.mail.Address;
import javax.mail.FetchProfile;
import javax.mail.Folder;
import javax.mail.Message;
import javax.mail.MessagingException;
import javax.mail.Multipart;
import javax.mail.Part;
import javax.mail.Session;
import javax.mail.Store;
import javax.mail.Transport;
import javax.mail.internet.InternetAddress;
import javax.mail.internet.MimeBodyPart;
import javax.mail.internet.MimeMessage;
import javax.mail.internet.MimeMultipart;

@CapacitorPlugin(name = "NativeMail")
public class NativeMailPlugin extends Plugin {

    private static final long SESSION_TTL_MS = 4L * 60L * 60L * 1000L; // 4 hours
    private final ExecutorService executor = Executors.newCachedThreadPool();

    private static class MailSessionData {
        final String email;
        final String password;
        final String fromName;
        final String smtpHost;
        final int smtpPort;
        final String imapHost;
        final int imapPort;
        final boolean imapVerified;
        final long createdAt;

        MailSessionData(
            String email,
            String password,
            String fromName,
            String smtpHost,
            int smtpPort,
            String imapHost,
            int imapPort,
            boolean imapVerified
        ) {
            this.email = email;
            this.password = password;
            this.fromName = fromName;
            this.smtpHost = smtpHost;
            this.smtpPort = smtpPort;
            this.imapHost = imapHost;
            this.imapPort = imapPort;
            this.imapVerified = imapVerified;
            this.createdAt = System.currentTimeMillis();
        }

        boolean isExpired() {
            return (System.currentTimeMillis() - createdAt) > SESSION_TTL_MS;
        }
    }

    // Strict in-memory session storage (never persisted to SharedPreferences or disk)
    private static volatile MailSessionData activeSession = null;

    static {
        // Ensure Android JavaMail MIME handlers are registered properly
        MailcapCommandMap mc = (MailcapCommandMap) CommandMap.getDefaultCommandMap();
        mc.addMailcap("text/html;; x-java-content-handler=com.sun.mail.handlers.text_html");
        mc.addMailcap("text/xml;; x-java-content-handler=com.sun.mail.handlers.text_xml");
        mc.addMailcap("text/plain;; x-java-content-handler=com.sun.mail.handlers.text_plain");
        mc.addMailcap("multipart/*;; x-java-content-handler=com.sun.mail.handlers.multipart_mixed");
        mc.addMailcap("message/rfc822;; x-java-content-handler=com.sun.mail.handlers.message_rfc822");
        CommandMap.setDefaultCommandMap(mc);
    }

    private static String sanitizeHeader(String input) {
        if (input == null) return "";
        return input.replace("\r", " ").replace("\n", " ").trim();
    }

    private static boolean isAllowedSmtpPort(int port) {
        return port == 25 || port == 465 || port == 587 || port == 2525;
    }

    private static boolean isAllowedImapPort(int port) {
        return port == 143 || port == 993;
    }

    private static String extractDomain(String email) {
        if (email != null) {
            int atIdx = email.indexOf('@');
            if (atIdx > 0 && atIdx < email.length() - 1) {
                String domain = email.substring(atIdx + 1).trim().toLowerCase(Locale.US);
                if (domain.contains(".") && domain.matches("^[a-z0-9.-]+$")) {
                    return domain;
                }
            }
        }
        return "regrafeliz.pt";
    }

    /**
     * When a user configures mail.example.com / smtp.example.com / imap.example.com
     * and the server presents a valid CA certificate for example.com on the exact same IP,
     * returns the verified parent domain so standard mail.* hostnames work seamlessly
     * without weakening TLS certificate validation.
     */
    private static String findSameIpParentHost(String host) {
        if (host == null) return null;
        String lower = host.trim().toLowerCase(Locale.US);
        String candidate = null;
        for (String prefix : Arrays.asList("mail.", "smtp.", "imap.", "webmail.")) {
            if (lower.startsWith(prefix)) {
                String rest = lower.substring(prefix.length());
                if (rest.contains(".")) {
                    candidate = rest;
                }
                break;
            }
        }
        if (candidate == null) return null;
        try {
            InetAddress[] origAddrs = InetAddress.getAllByName(lower);
            InetAddress[] parentAddrs = InetAddress.getAllByName(candidate);
            Set<String> origIps = new HashSet<>();
            for (InetAddress a : origAddrs) {
                origIps.add(a.getHostAddress());
            }
            for (InetAddress a : parentAddrs) {
                if (origIps.contains(a.getHostAddress())) {
                    return candidate;
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static boolean isHostnameIdentityError(Throwable t) {
        Throwable cur = t;
        while (cur != null) {
            String msg = cur.getMessage();
            if (msg != null) {
                String lower = msg.toLowerCase(Locale.US);
                if (
                    lower.contains("verify identity") ||
                    lower.contains("hostname") ||
                    lower.contains("subject alternative") ||
                    lower.contains("sslpeerunverified")
                ) {
                    return true;
                }
            }
            if (cur.getCause() == cur) break;
            cur = cur.getCause();
        }
        return false;
    }

    private static Properties buildSmtpProperties(String host, int port, String senderDomain) {
        Properties props = new Properties();
        String ehloHost = (senderDomain != null && senderDomain.contains(".")) ? senderDomain : "regrafeliz.pt";
        props.put("mail.smtp.host", host);
        props.put("mail.smtp.port", String.valueOf(port));
        props.put("mail.smtp.localhost", ehloHost);
        props.put("mail.smtp.auth", "true");
        props.put("mail.smtp.connectiontimeout", "15000");
        props.put("mail.smtp.timeout", "20000");
        props.put("mail.smtp.writetimeout", "20000");
        props.put("mail.smtp.ssl.checkserveridentity", "true");

        if (port == 465) {
            props.put("mail.smtp.ssl.enable", "true");
        } else if (port == 587) {
            props.put("mail.smtp.starttls.enable", "true");
            props.put("mail.smtp.starttls.required", "true");
        } else {
            props.put("mail.smtp.starttls.enable", "true");
        }

        return props;
    }

    private static Properties buildImapProperties(String host, int port) {
        Properties props = new Properties();
        boolean useSsl = (port == 993);
        String proto = useSsl ? "imaps" : "imap";
        props.put("mail.store.protocol", proto);
        props.put("mail." + proto + ".host", host);
        props.put("mail." + proto + ".port", String.valueOf(port));
        props.put("mail." + proto + ".connectiontimeout", "12000");
        props.put("mail." + proto + ".timeout", "15000");
        props.put("mail." + proto + ".writetimeout", "15000");
        props.put("mail." + proto + ".ssl.checkserveridentity", "true");
        if (!useSsl) {
            props.put("mail.imap.starttls.enable", "true");
        }
        return props;
    }

    private static String extractFriendlyError(Throwable t) {
        Throwable cur = t;
        String best = t.getMessage();
        while (cur.getCause() != null && cur.getCause() != cur) {
            cur = cur.getCause();
            if (cur.getMessage() != null && !cur.getMessage().trim().isEmpty()) {
                best = cur.getMessage();
            }
        }
        if (best == null || best.trim().isEmpty()) {
            return "Não foi possível ligar ao servidor SMTP.";
        }
        String lower = best.toLowerCase(Locale.US);
        if (lower.contains("535") || lower.contains("authentication failed") || lower.contains("invalid credentials")) {
            return "Email ou palavra-passe incorretos no servidor SMTP (" + best + ").";
        }
        if (lower.contains("unknownhost") || lower.contains("unable to resolve host")) {
            return "Servidor SMTP não encontrado. Confirme o endereço do servidor e a ligação à internet.";
        }
        if (lower.contains("timed out") || lower.contains("timeout")) {
            return "Tempo esgotado ao ligar ao servidor. Experimente alternar entre a porta 465 (SSL) e 587 (STARTTLS).";
        }
        if (lower.contains("ssl") || lower.contains("handshake") || lower.contains("certificate") || lower.contains("verify identity")) {
            return "Erro de certificado SSL/TLS no servidor (" + best + "). Verifique a porta (465 SSL vs 587 STARTTLS) e o nome do servidor.";
        }
        return best;
    }

    private static String connectSmtpWithParentFallback(
        String requestedHost,
        int port,
        String email,
        String password
    ) throws Exception {
        String senderDomain = extractDomain(email);
        Transport transport = null;
        try {
            Properties smtpProps = buildSmtpProperties(requestedHost, port, senderDomain);
            Session smtpSession = Session.getInstance(smtpProps);
            transport = smtpSession.getTransport("smtp");
            transport.connect(requestedHost, port, email, password);
            transport.close();
            transport = null;
            return requestedHost;
        } catch (Exception firstErr) {
            if (transport != null) {
                try {
                    transport.close();
                } catch (Exception ignored) {
                }
                transport = null;
            }
            if (isHostnameIdentityError(firstErr)) {
                String parentHost = findSameIpParentHost(requestedHost);
                if (parentHost != null) {
                    Properties parentProps = buildSmtpProperties(parentHost, port, senderDomain);
                    Session parentSession = Session.getInstance(parentProps);
                    transport = parentSession.getTransport("smtp");
                    try {
                        transport.connect(parentHost, port, email, password);
                        return parentHost;
                    } finally {
                        try {
                            transport.close();
                        } catch (Exception ignored) {
                        }
                    }
                }
            }
            throw firstErr;
        }
    }

    private static String connectImapWithParentFallback(
        String requestedHost,
        int port,
        String email,
        String password
    ) {
        String proto = (port == 993) ? "imaps" : "imap";
        Store store = null;
        try {
            Properties imapProps = buildImapProperties(requestedHost, port);
            Session imapSession = Session.getInstance(imapProps);
            store = imapSession.getStore(proto);
            store.connect(requestedHost, port, email, password);
            store.close();
            return requestedHost;
        } catch (Exception firstErr) {
            if (store != null) {
                try {
                    store.close();
                } catch (Exception ignored) {
                }
                store = null;
            }
            if (isHostnameIdentityError(firstErr)) {
                String parentHost = findSameIpParentHost(requestedHost);
                if (parentHost != null) {
                    try {
                        Properties parentProps = buildImapProperties(parentHost, port);
                        Session parentSession = Session.getInstance(parentProps);
                        store = parentSession.getStore(proto);
                        store.connect(parentHost, port, email, password);
                        return parentHost;
                    } catch (Exception ignored) {
                        return null;
                    } finally {
                        if (store != null) {
                            try {
                                store.close();
                            } catch (Exception ignored) {
                            }
                        }
                    }
                }
            }
            return null;
        }
    }

    @PluginMethod
    public void login(PluginCall call) {
        final String email = sanitizeHeader(call.getString("email", ""));
        final String password = call.getString("password", "");
        final String fromName = sanitizeHeader(call.getString("fromName", "Regra Feliz — Mediação de Seguros"));
        final String smtpHost = sanitizeHeader(call.getString("smtpHost", "")).toLowerCase(Locale.US);
        final Integer smtpPortObj = call.getInt("smtpPort", 465);
        final int smtpPort = smtpPortObj != null ? smtpPortObj : 465;
        final String imapHostRaw = sanitizeHeader(call.getString("imapHost", smtpHost)).toLowerCase(Locale.US);
        final String imapHost = imapHostRaw.isEmpty() ? smtpHost : imapHostRaw;
        final Integer imapPortObj = call.getInt("imapPort", 993);
        final int imapPort = imapPortObj != null ? imapPortObj : 993;

        if (email.isEmpty() || !email.contains("@")) {
            call.reject("Endereço de email inválido.");
            return;
        }
        if (password == null || password.isEmpty()) {
            call.reject("Introduza a palavra-passe da conta de email.");
            return;
        }
        if (smtpHost.isEmpty()) {
            call.reject("Indique o servidor de saída (SMTP).");
            return;
        }
        if (!isAllowedSmtpPort(smtpPort)) {
            call.reject("Porta SMTP " + smtpPort + " não permitida.");
            return;
        }
        if (!isAllowedImapPort(imapPort)) {
            call.reject("Porta IMAP " + imapPort + " não permitida.");
            return;
        }

        executor.execute(() -> {
            ClassLoader originalCl = Thread.currentThread().getContextClassLoader();
            Thread.currentThread().setContextClassLoader(NativeMailPlugin.class.getClassLoader());
            try {
                // 1. Verify SMTP connection (supports mail.* with valid same-IP parent SSL certs)
                String verifiedSmtpHost = connectSmtpWithParentFallback(smtpHost, smtpPort, email, password);

                // 2. Quick optional IMAP verification
                String verifiedImapHost = connectImapWithParentFallback(imapHost, imapPort, email, password);
                boolean imapOk = (verifiedImapHost != null);

                activeSession = new MailSessionData(
                    email,
                    password,
                    fromName.isEmpty() ? email : fromName,
                    verifiedSmtpHost,
                    smtpPort,
                    imapOk ? verifiedImapHost : imapHost,
                    imapPort,
                    imapOk
                );

                JSObject result = new JSObject();
                result.put("email", activeSession.email);
                result.put("fromName", activeSession.fromName);
                result.put("smtpHost", activeSession.smtpHost);
                result.put("smtpPort", activeSession.smtpPort);
                result.put("imapVerified", activeSession.imapVerified);
                call.resolve(result);
            } catch (Exception ex) {
                call.reject("Falha na ligação SMTP: " + extractFriendlyError(ex));
            } finally {
                Thread.currentThread().setContextClassLoader(originalCl);
            }
        });
    }

    @PluginMethod
    public void send(PluginCall call) {
        final MailSessionData sessionData = activeSession;
        if (sessionData == null || sessionData.isExpired()) {
            activeSession = null;
            call.reject("Sessão SMTP expirada. Volte a ligar a conta de email.");
            return;
        }

        final String to = sanitizeHeader(call.getString("to", ""));
        final String subject = sanitizeHeader(call.getString("subject", ""));
        final String textBody = call.getString("textBody", "");
        final String htmlBody = call.getString("htmlBody", "");

        if (to.isEmpty() || !to.contains("@")) {
            call.reject("Endereço de email do destinatário inválido.");
            return;
        }
        if (subject.isEmpty()) {
            call.reject("O assunto do email não pode estar vazio.");
            return;
        }

        executor.execute(() -> {
            ClassLoader originalCl = Thread.currentThread().getContextClassLoader();
            Thread.currentThread().setContextClassLoader(NativeMailPlugin.class.getClassLoader());
            Transport transport = null;
            try {
                String senderDomain = extractDomain(sessionData.email);
                Properties smtpProps = buildSmtpProperties(sessionData.smtpHost, sessionData.smtpPort, senderDomain);
                Session smtpSession = Session.getInstance(smtpProps);

                // Clean RFC 5322 UUID Message-ID matching standard desktop/mobile mail clients
                final String customMessageId = "<" + UUID.randomUUID().toString() + "@" + senderDomain + ">";

                MimeMessage message = new MimeMessage(smtpSession) {
                    @Override
                    protected void updateMessageID() throws MessagingException {
                        setHeader("Message-ID", customMessageId);
                    }
                };

                message.setFrom(new InternetAddress(sessionData.email, sessionData.fromName, "UTF-8"));
                message.setRecipient(Message.RecipientType.TO, new InternetAddress(to));
                message.setSubject(subject, "UTF-8");
                message.setSentDate(new Date());

                if (htmlBody != null && !htmlBody.trim().isEmpty()) {
                    MimeMultipart multipart = new MimeMultipart("alternative");

                    MimeBodyPart textPart = new MimeBodyPart();
                    textPart.setText(textBody != null ? textBody : "", "UTF-8", "plain");
                    multipart.addBodyPart(textPart);

                    MimeBodyPart htmlPart = new MimeBodyPart();
                    htmlPart.setContent(htmlBody, "text/html; charset=UTF-8");
                    multipart.addBodyPart(htmlPart);

                    message.setContent(multipart);
                } else {
                    message.setText(textBody != null ? textBody : "", "UTF-8", "plain");
                }
                message.saveChanges();

                transport = smtpSession.getTransport("smtp");
                transport.connect(sessionData.smtpHost, sessionData.smtpPort, sessionData.email, sessionData.password);
                transport.sendMessage(message, message.getAllRecipients());
                transport.close();
                transport = null;

                JSObject result = new JSObject();
                result.put("messageId", customMessageId);
                call.resolve(result);
            } catch (Exception ex) {
                call.reject("Erro ao enviar email pelo servidor SMTP: " + extractFriendlyError(ex));
            } finally {
                if (transport != null) {
                    try {
                        transport.close();
                    } catch (Exception ignored) {
                    }
                }
                Thread.currentThread().setContextClassLoader(originalCl);
            }
        });
    }

    private static String readSmallSnippet(Part part) {
        try {
            Object content = part.getContent();
            if (content instanceof String) {
                String s = (String) content;
                return s.length() > 3500 ? s.substring(0, 3500) : s;
            }
            if (content instanceof Multipart) {
                Multipart mp = (Multipart) content;
                StringBuilder sb = new StringBuilder();
                int maxParts = Math.min(mp.getCount(), 4);
                for (int i = 0; i < maxParts && sb.length() < 3500; i++) {
                    sb.append(' ').append(readSmallSnippet(mp.getBodyPart(i)));
                }
                return sb.toString();
            }
            if (content instanceof InputStream) {
                InputStream is = (InputStream) content;
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[1024];
                int read;
                int total = 0;
                while ((read = is.read(buf)) != -1 && total < 3500) {
                    out.write(buf, 0, read);
                    total += read;
                }
                return new String(out.toByteArray(), StandardCharsets.UTF_8);
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    @PluginMethod
    public void verifyDeliveries(PluginCall call) {
        final MailSessionData sessionData = activeSession;
        if (sessionData == null || sessionData.isExpired()) {
            activeSession = null;
            call.reject("Sessão expirada. Volte a ligar a conta de email.");
            return;
        }

        final JSArray itemsArray = call.getArray("items", new JSArray());
        if (itemsArray == null || itemsArray.length() == 0) {
            JSObject emptyRes = new JSObject();
            emptyRes.put("results", new JSObject());
            call.resolve(emptyRes);
            return;
        }

        final List<String[]> targetItems = new ArrayList<>();
        int count = Math.min(itemsArray.length(), 200);
        for (int i = 0; i < count; i++) {
            JSONObject obj = itemsArray.optJSONObject(i);
            if (obj != null) {
                String id = obj.optString("id", "");
                String targetEmail = obj.optString("email", "").trim().toLowerCase(Locale.US);
                if (!id.isEmpty() && !targetEmail.isEmpty()) {
                    targetItems.add(new String[] { id, targetEmail });
                }
            }
        }

        executor.execute(() -> {
            ClassLoader originalCl = Thread.currentThread().getContextClassLoader();
            Thread.currentThread().setContextClassLoader(NativeMailPlugin.class.getClassLoader());
            Store store = null;
            Folder inbox = null;
            try {
                Properties imapProps = buildImapProperties(sessionData.imapHost, sessionData.imapPort);
                Session imapSession = Session.getInstance(imapProps);
                String proto = (sessionData.imapPort == 993) ? "imaps" : "imap";
                store = imapSession.getStore(proto);
                store.connect(sessionData.imapHost, sessionData.imapPort, sessionData.email, sessionData.password);

                inbox = store.getFolder("INBOX");
                inbox.open(Folder.READ_ONLY);

                int totalMsgs = inbox.getMessageCount();
                List<String[]> bounceEntries = new ArrayList<>();
                Map<String, String> replySenders = new HashMap<>();

                if (totalMsgs > 0) {
                    int start = Math.max(1, totalMsgs - 59);
                    Message[] messages = inbox.getMessages(start, totalMsgs);
                    FetchProfile fp = new FetchProfile();
                    fp.add(FetchProfile.Item.ENVELOPE);
                    inbox.fetch(messages, fp);

                    long sevenDaysAgo = System.currentTimeMillis() - (7L * 24L * 60L * 60L * 1000L);

                    for (int i = messages.length - 1; i >= 0; i--) {
                        Message msg = messages[i];
                        Date received = msg.getReceivedDate() != null ? msg.getReceivedDate() : msg.getSentDate();
                        if (received != null && received.getTime() < sevenDaysAgo) {
                            continue;
                        }

                        StringBuilder fromBuilder = new StringBuilder();
                        Address[] froms = msg.getFrom();
                        if (froms != null) {
                            for (Address a : froms) {
                                if (a instanceof InternetAddress) {
                                    String addr = ((InternetAddress) a).getAddress();
                                    if (addr != null) {
                                        fromBuilder.append(addr.toLowerCase(Locale.US)).append(' ');
                                    }
                                } else if (a != null) {
                                    fromBuilder.append(a.toString().toLowerCase(Locale.US)).append(' ');
                                }
                            }
                        }

                        String fromAddr = fromBuilder.toString().trim();
                        String subject = msg.getSubject() != null ? msg.getSubject() : "";
                        String subjectLower = subject.toLowerCase(Locale.US);

                        boolean isBounce =
                            fromAddr.contains("mailer-daemon") ||
                            fromAddr.contains("postmaster") ||
                            subjectLower.contains("delivery status notification") ||
                            subjectLower.contains("undeliverable") ||
                            subjectLower.contains("mail delivery") ||
                            subjectLower.contains("returned mail") ||
                            subjectLower.contains("failure notice");

                        if (isBounce) {
                            String bodySnippet = readSmallSnippet(msg);
                            String combined = (fromAddr + " " + subjectLower + " " + bodySnippet.toLowerCase(Locale.US));
                            bounceEntries.add(new String[] {
                                combined,
                                subject.isEmpty() ? "Mensagem devolvida pelo servidor de destino." : subject
                            });
                        } else if (froms != null) {
                            for (Address a : froms) {
                                if (a instanceof InternetAddress) {
                                    String addr = ((InternetAddress) a).getAddress();
                                    if (addr != null && !addr.isEmpty()) {
                                        String key = addr.toLowerCase(Locale.US);
                                        if (!replySenders.containsKey(key)) {
                                            replySenders.put(
                                                key,
                                                subject.isEmpty()
                                                    ? "O cliente respondeu ao email."
                                                    : "Respondeu: \"" + subject + "\""
                                            );
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                JSObject resultsObj = new JSObject();
                for (String[] item : targetItems) {
                    String id = item[0];
                    String target = item[1];

                    String matchedBounce = null;
                    for (String[] b : bounceEntries) {
                        if (b[0].contains(target)) {
                            matchedBounce = b[1];
                            break;
                        }
                    }

                    JSObject entry = new JSObject();
                    if (matchedBounce != null) {
                        entry.put("status", "bounced");
                        entry.put("bounceReason", matchedBounce);
                    } else if (replySenders.containsKey(target)) {
                        entry.put("status", "replied");
                        entry.put("replySnippet", replySenders.get(target));
                    } else {
                        entry.put("status", "delivered");
                    }
                    resultsObj.put(id, entry);
                }

                JSObject payload = new JSObject();
                payload.put("results", resultsObj);
                call.resolve(payload);
            } catch (Exception ex) {
                call.reject("Erro IMAP: " + extractFriendlyError(ex));
            } finally {
                if (inbox != null) {
                    try {
                        if (inbox.isOpen()) inbox.close(false);
                    } catch (Exception ignored) {
                    }
                }
                if (store != null) {
                    try {
                        store.close();
                    } catch (Exception ignored) {
                    }
                }
                Thread.currentThread().setContextClassLoader(originalCl);
            }
        });
    }

    @PluginMethod
    public void logout(PluginCall call) {
        activeSession = null;
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }
}
