package com.jonathansoriano.enterprisedevgroupproject.messages;

import com.jonathansoriano.enterprisedevgroupproject.messages.dto.ConversationResponse;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.junit.jupiter.SpringExtension;
import org.springframework.test.web.servlet.MockMvc;

import java.sql.Date;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@ExtendWith(SpringExtension.class)
@WebMvcTest(controllers = ConversationController.class)
@AutoConfigureMockMvc(addFilters = false)
class ConversationControllerTest {

    @MockitoBean
    private MessagingService messagingService;
    @Autowired
    private MockMvc mockMvc;

    @Test
    void softDeleteConversationForUser() {
        //Arrange - What do we need to make this method work? We need a list of ConverstationResponses.
        List<ConversationResponse> converstationList = getConverstationList();

        //when(messagingService.listMessages(any(), any())).thenReturn(converstationList);
        //Act

        //Assert
    }

    private static List<ConversationResponse> getConverstationList(){
        List<ConversationResponse> converstationList = new ArrayList<>();
        
        ConversationResponse converstation1 = ConversationResponse.builder()
                .id(1L)
                .type(ConversationType.DIRECT)
                .listingId(null)
                .participantEmails(List.of("jonathan.s.sanjuan@outlook.com", "test@mail.com"))
                .participantNames(List.of("Jon Soriano Sanjuan", "Test Test Test"))
                .unreadCount(0)
                .createdAt(Instant.parse("2026-10-30T18:15:11.703410Z"))
                .lastMessage("Test Message 1")
                .lastMessageSenderEmail("jonathan.s.sanjuan@outlook.com")
                .lastMessageAt(Instant.parse("2026-10-30T18:15:11.703410Z"))
                .build();

        ConversationResponse converstation2 = ConversationResponse.builder()
                .id(2L)
                .type(ConversationType.DIRECT)
                .listingId(null)
                .participantEmails(List.of("jonathan.s.sanjuan@outlook.com", "test2@mail.com"))
                .participantNames(List.of("Jon Soriano Sanjuan", "Test2 Test2 Test2"))
                .unreadCount(0)
                .createdAt(Instant.parse("2026-10-31T18:15:11.703410Z"))
                .lastMessage("Test Message 2")
                .lastMessageSenderEmail("jonathan.s.sanjuan@outlook.com")
                .lastMessageAt(Instant.parse("2026-10-31T18:15:11.703410Z"))
                .build();

        converstationList.add(converstation1);
        converstationList.add(converstation2);
        return converstationList;
    }
}