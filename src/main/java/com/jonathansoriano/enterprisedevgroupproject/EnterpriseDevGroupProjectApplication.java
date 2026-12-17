package com.jonathansoriano.enterprisedevgroupproject;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class EnterpriseDevGroupProjectApplication {

    public static void main(String[] args) {
        SpringApplication.run(EnterpriseDevGroupProjectApplication.class, args);
    }
}