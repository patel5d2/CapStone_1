package com.jonathansoriano.enterprisedevgroupproject.messages;

import com.jonathansoriano.enterprisedevgroupproject.identity.CallerIdentity;
import com.jonathansoriano.enterprisedevgroupproject.messages.dto.ConversationResponse;
import com.jonathansoriano.enterprisedevgroupproject.messages.dto.MessageResponse;
import com.jonathansoriano.enterprisedevgroupproject.messages.dto.SendMessageRequest;
import com.jonathansoriano.enterprisedevgroupproject.messages.dto.StartConversationRequest;
import com.jonathansoriano.enterprisedevgroupproject.security.CurrentUser;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Set;

@RestController
@RequestMapping("/api/messages/conversations")
public class ConversationController {

    private final MessagingService messagingService;
    private final CallerIdentity identity;

    public ConversationController(MessagingService messagingService, CallerIdentity identity) {
        this.messagingService = messagingService;
        this.identity = identity;
    }

    @GetMapping
    public ResponseEntity<List<ConversationResponse>> list(@AuthenticationPrincipal Jwt clerkSession) {
        return ResponseEntity.ok(messagingService.listConversations(identity.caller(clerkSession)));
    }

    @PostMapping
    public ResponseEntity<ConversationResponse> start(@RequestBody StartConversationRequest request,
                                                        @AuthenticationPrincipal Jwt clerkSession) {
        ConversationResponse response = messagingService.startConversation(request, identity.caller(clerkSession));
        return new ResponseEntity<>(response, HttpStatus.CREATED);
    }

    @PostMapping("/delete")
    public ResponseEntity<List<ConversationParticipant>> softDeleteConversationForUser(@RequestBody Set<Long> ids, @AuthenticationPrincipal Jwt clerkSession){
        //We send our conversation Id's to the service layer and if we get a list of Conversation Participant, we return a OK status and the updated convo participants objects
        List<ConversationParticipant> response= messagingService.softDeleteConversation(ids, CurrentUser.emailOf(clerkSession));
        return new ResponseEntity<>(response, HttpStatus.OK);
    }

    @GetMapping("/{id}/messages")
    public ResponseEntity<List<MessageResponse>> listMessages(@PathVariable Long id,
                                                                @AuthenticationPrincipal Jwt clerkSession) {
        return ResponseEntity.ok(messagingService.listMessages(id, identity.caller(clerkSession)));
    }

    @PostMapping("/{id}/messages")
    public ResponseEntity<MessageResponse> sendMessage(@PathVariable Long id, @Valid @RequestBody SendMessageRequest request,
                                                         @AuthenticationPrincipal Jwt clerkSession) {
        MessageResponse response = messagingService.sendMessage(id, request, identity.caller(clerkSession));
        return new ResponseEntity<>(response, HttpStatus.CREATED);
    }

    @PostMapping("/{id}/read")
    public ResponseEntity<Void> markRead(@PathVariable Long id, @AuthenticationPrincipal Jwt clerkSession) {
        messagingService.markRead(id, identity.caller(clerkSession));
        return ResponseEntity.noContent().build();
    }
}
